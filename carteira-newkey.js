// Tela que busca uma cota no Newkey: publicar, adicionar e atualizar.
// O servidor só consulta; nada é gravado sem o clique de confirmação.

const SERVIDOR_NEWKEY = window.SERVIDOR_NEWKEY || 'https://ferramentas.motoetrilha.com.br';
const ESPERA_ENTRE_CONSULTAS = 3000;
const LIMITE_DE_ESPERA = 5 * 60 * 1000;

// "busca" muda a cada abertura ou fechamento, para descartar respostas atrasadas.
const nk = { modo: null, cotaId: null, busca: 0, resultado: null, salvando: false };

const cotaDaTela = () => estado.cotas.find((c) => c.id === nk.cotaId) || null;
const idsLigados = () => new Set(estado.cotas.map((c) => c.carta_propria_id).filter(Boolean));

function situacaoDaBusca(texto, erro = false) {
    $('nkStatus').textContent = texto;
    $('nkStatus').classList.toggle('carteira-alerta', erro);
}

function limparResultado() {
    nk.resultado = null;
    $('nkAvisos').innerHTML = '';
    $('nkResumo').innerHTML = '';
    $('nkResumo').style.display = 'none';
    $('nkAnuncio').style.display = 'none';
    $('nkConfirmarBtn').style.display = 'none';
}

function mostrarAvisos(avisos) {
    $('nkAvisos').innerHTML = avisos.map((a) => `<div class="aviso-lance pendente">${escapar(a)}</div>`).join('');
}

function fecharNewkey() {
    nk.busca += 1;
    nk.modo = null;
    limparResultado();
    $('nkBox').style.display = 'none';
}

function abrirNewkey(modo, cota) {
    nk.busca += 1;
    nk.modo = modo;
    nk.cotaId = cota ? cota.id : null;
    nk.salvando = false;
    limparResultado();
    situacaoDaBusca(modo === 'adicionar' ? 'Informe o grupo e a cota.' : '');
    const nome = cota ? `${cota.grupo}/${cota.cota}` : '';
    $('nkTitulo').textContent = { adicionar: 'Adicionar cota', atualizar: `Atualizar ${nome} pelo Newkey`, publicar: `Publicar ${nome}` }[modo];
    $('nkBusca').style.display = modo === 'adicionar' ? 'flex' : 'none';
    $('nkGrupo').value = cota ? cota.grupo : '';
    $('nkCota').value = cota ? cota.cota : '';
    $('nkBox').style.display = 'block';
    $('nkBox').scrollIntoView({ behavior: 'smooth' });
    if (cota) buscarNoNewkey();
}

async function chamarServidor(caminho, token, opcoes = {}) {
    let resposta;
    try {
        resposta = await fetch(SERVIDOR_NEWKEY + caminho, {
            ...opcoes,
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
        });
    } catch {
        throw new Error('Não consegui falar com o servidor.');
    }
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
        throw new Error(typeof corpo.detail === 'string' ? corpo.detail : `O servidor respondeu com erro ${resposta.status}.`);
    }
    return corpo;
}

async function buscarNoNewkey() {
    const grupo = $('nkGrupo').value.trim();
    const cota = $('nkCota').value.trim();
    if (!/^\d{1,6}$/.test(grupo) || !/^\d{1,4}$/.test(cota)) {
        situacaoDaBusca('Informe grupo e cota só com números.', true);
        return;
    }
    nk.busca += 1;
    const busca = nk.busca;
    limparResultado();
    $('nkBuscarBtn').disabled = true;
    situacaoDaBusca('Entrando no Newkey pelo servidor… costuma levar cerca de um minuto.');
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (!session) return mostrarSemSessao();
        const { pedido } = await chamarServidor('/carteira/extrato', session.access_token,
            { method: 'POST', body: JSON.stringify({ grupo, cota }) });
        const limite = Date.now() + LIMITE_DE_ESPERA;
        while (busca === nk.busca) {
            await new Promise((ok) => setTimeout(ok, ESPERA_ENTRE_CONSULTAS));
            if (busca !== nk.busca) return;
            const r = await chamarServidor(`/carteira/extrato/${encodeURIComponent(pedido)}`, session.access_token);
            if (r.estado === 'erro') throw new Error(r.mensagem);
            if (r.estado === 'pronto') {
                const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
                return await usarExtrato(new Blob([bytes], { type: 'application/pdf' }), r.posicao, busca);
            }
            if (Date.now() > limite) throw new Error('O servidor demorou demais.');
        }
    } catch (e) {
        if (busca === nk.busca) situacaoDaBusca(`${e.message} Você pode escolher o PDF do extrato.`, true);
    } finally {
        $('nkBuscarBtn').disabled = false;
    }
}

async function usarExtrato(arquivo, posicao, busca) {
    let texto;
    try {
        texto = await extrairTextoPDF(arquivo);
    } catch (e) {
        if (busca === nk.busca) situacaoDaBusca(`Não consegui ler o PDF: ${e.message}`, true);
        return;
    }
    if (busca !== nk.busca) return;
    limparResultado();
    const dados = lerDadosDoExtrato(texto);
    if (!dados) return situacaoDaBusca('Este arquivo não parece ser o extrato do consorciado.', true);

    const cota = cotaDaTela();
    if (nk.modo === 'publicar') return prepararAnuncio(cota, dados, parsearExtrato(texto), posicao);
    prepararCota(cota, dados, posicao);
}

// ---- Adicionar e atualizar ----

function prepararCota(cota, dados, posicao) {
    const titular = titularDoNome(dados.nome, estado.titulares);
    if (!titular) {
        return situacaoDaBusca(`Esta cota está em nome de "${dados.nome}", que não é um titular ativo da carteira `
            + '(pode ter sido transferida). Nada foi salvo.', true);
    }
    if (cota && cota.contrato !== dados.contrato) {
        return situacaoDaBusca(`O extrato é do contrato ${dados.contrato}, e esta cota está com o ${cota.contrato}. Nada foi salvo.`, true);
    }
    const existente = estado.cotas.find((c) => c.contrato === dados.contrato) || null;
    const registro = registroDoNewkey(dados, posicao, new Date().toISOString(), existente);
    nk.resultado = { tipo: 'cota', dados, titular, existente, registro };

    const avisos = [];
    if (existente) {
        avisos.push(existente.vinculo === 'excluida'
            ? 'Esta cota estava como excluída. Ao salvar, ela volta para a carteira.'
            : 'Esta cota já está cadastrada. Ao salvar, os dados dela são atualizados.');
    } else if (estado.cotas.some((c) => c.grupo === dados.grupo && c.cota === dados.cota)) {
        avisos.push('Já existe este grupo/cota na carteira com outro número de contrato. Confira qual está valendo.');
    }
    if (dados.versao !== '00') avisos.push(`A versão da cota é ${dados.versao}: confira se ela não está cancelada.`);
    if (!posicao) avisos.push('PDF escolhido à mão: entrega do bem e desclassificação não são conferidas.');
    mostrarAvisos(avisos);

    const linhas = [
        ['Cota', `${dados.grupo}/${dados.cota}`], ['Titular', titular.nome], ['Contrato', dados.contrato],
        ['Bem', dados.bem || '—'], ['Crédito', moeda(dados.valor_bem)],
        ['Parcelas pagas / restantes', `${dados.parcelas_pagas ?? '—'} / ${dados.parcelas_a_pagar ?? '—'}`],
        ['Em atraso', registro.parcelas_atraso ?? '—'], ['Vencimento', data(dados.data_vencimento)],
        ['Contemplação', ROTULO_CONTEMPLACAO[registro.portal_situacao]
            + (dados.data_contemplacao ? ` em ${data(dados.data_contemplacao)} (${dados.tipo_contemplacao || '—'})` : '')]
    ];
    if (registro.portal_lance_valor) {
        linhas.push(['Lance a pagar', `${moeda(registro.portal_lance_valor)} até ${data(registro.portal_lance_vencimento)}`]);
    }
    $('nkResumo').innerHTML = linhas.map(([r, v]) => `<div><span>${r}</span><strong>${escapar(v)}</strong></div>`).join('');
    $('nkResumo').style.display = '';
    $('nkConfirmarBtn').textContent = 'Salvar na carteira';
    $('nkConfirmarBtn').style.display = '';
    situacaoDaBusca('Confira e salve.');
}

async function salvarCota() {
    const { dados, titular, existente, registro } = nk.resultado;
    const completo = { ...registro, titular_id: titular.id, grupo: dados.grupo, cota: dados.cota, vinculo: 'confirmada' };
    const tabela = supabaseClient.from('carteira_cotas');
    const consulta = existente
        ? tabela.update(completo).eq('id', existente.id).select('id').single()
        : tabela.insert({ ...completo, contrato: dados.contrato }).select('id').single();
    const salva = await banco(consulta);
    if (!salva) return;
    fecharNewkey();
    await carregarTudo();
    mostrarAviso(`Cota ${dados.grupo}/${dados.cota} salva com os dados do Newkey.`);
    abrirDetalhe(salva.id);
}

// ---- Publicar ----

function prepararAnuncio(cota, dados, extrato, posicao) {
    const erro = conferirExtrato(cota, extrato);
    if (erro) return situacaoDaBusca(erro, true);

    const avisos = avisosDaPublicacao(cota, extrato, posicao, dados);
    if (!titularDoNome(dados.nome, estado.titulares)) {
        avisos.unshift(`⚠️ No Newkey a cota está em nome de "${dados.nome}", que não é um titular ativo.`);
    }
    if (dados.contrato !== cota.contrato) {
        avisos.unshift(`⚠️ O contrato do extrato (${dados.contrato}) é diferente do da carteira (${cota.contrato}).`);
    }
    const cartas = [...estado.cartas.values()];
    if (cartas.some((c) => c.vendida_em && mesmaCota(c, cota))) {
        avisos.unshift('⚠️ Existe um anúncio VENDIDO com este grupo e cota. Confira antes de publicar de novo.');
    }
    const registroNewkey = registroDoNewkey(dados, posicao, new Date().toISOString(), cota);
    const existente = anuncioExistente(cartas, cota, idsLigados());
    nk.resultado = { tipo: 'anuncio', existente, registroNewkey, grupo: extrato.grupo, cota: extrato.cota, administradora: extrato.administradora };
    mostrarAvisos(avisos);

    if (existente) {
        $('nkConfirmarBtn').textContent = 'Ligar a este anúncio';
        $('nkConfirmarBtn').style.display = '';
        return situacaoDaBusca(`Esta cota já tem anúncio no site (nº ${existente.numero_sequencial ?? existente.id}, `
            + `crédito ${moeda(existente.credito)}). Não vou criar outro.`);
    }
    $('nkAnuncio').reset();
    $('nkTipo').value = tipoSugerido(dados.produto);
    $('nkCredito').value = extrato.credito ?? '';
    $('nkPrazo').value = extrato.prazo ?? '';
    $('nkParcela').value = extrato.parcela ?? '';
    $('nkVencimento').value = dataDoPortal(extrato.vencimento) || '';
    $('nkCusto').value = extrato.custoDaCarta === null ? '' : extrato.custoDaCarta.toFixed(2);
    calcularEntrada();
    $('nkAnuncio').style.display = '';
    $('nkConfirmarBtn').textContent = 'Publicar no site';
    $('nkConfirmarBtn').style.display = '';
    situacaoDaBusca('Confira os valores e informe o ágio.');
    $('nkAgio').focus();
}

function calcularEntrada() {
    const custo = $('nkCusto').value;
    const agio = $('nkAgio').value;
    $('nkEntrada').textContent = custo === '' || agio === '' ? '—' : moeda(Math.round((Number(custo) + Number(agio)) * 100) / 100);
}

async function publicarCota() {
    const cota = cotaDaTela();
    const { existente, registroNewkey, grupo, cota: numeroCota, administradora } = nk.resultado;
    let cartaId = existente ? existente.id : null;
    if (!existente) {
        const { registro, erro } = montarAnuncio({
            administradora, grupo, cota: numeroCota, tipo: $('nkTipo').value, credito: $('nkCredito').value,
            custo: $('nkCusto').value, agio: $('nkAgio').value, prazo: $('nkPrazo').value,
            parcela: $('nkParcela').value, vencimento: $('nkVencimento').value
        });
        if (erro) return situacaoDaBusca(erro, true);
        // Relê os anúncios: outro aparelho ou o admin pode ter cadastrado nesse meio tempo.
        const atuais = await banco(supabaseClient.from('cartas_proprias').select('id, grupo, cota, vendida_em'));
        if (!atuais) return;
        if (anuncioExistente(atuais, cota, idsLigados())) {
            await carregarTudo();
            return situacaoDaBusca('Um anúncio desta cota acabou de ser cadastrado. Busque de novo para ligar a ele.', true);
        }
        const criado = await banco(supabaseClient.from('cartas_proprias').insert(registro).select('id').single());
        if (!criado) return;
        cartaId = criado.id;
    }
    const ligada = await banco(supabaseClient.from('carteira_cotas')
        .update({ ...registroNewkey, carta_propria_id: cartaId }).eq('id', cota.id));
    if (!ligada) {
        // O anúncio recém-criado sem ligação seria duplicado numa nova tentativa.
        const desfeito = existente || await banco(supabaseClient.from('cartas_proprias').delete().eq('id', cartaId));
        situacaoDaBusca(desfeito
            ? 'Não consegui ligar o anúncio à cota. Nada ficou publicado; tente de novo.'
            : 'O anúncio foi criado, mas não ficou ligado à cota. Abra a cota e selecione em "Carta anunciada no site".', true);
        return;
    }
    const nome = `${cota.grupo}/${cota.cota}`;
    fecharNewkey();
    await carregarTudo();
    mostrarAviso(existente ? `Cota ${nome} ligada ao anúncio.` : `Cota ${nome} publicada no site.`);
}

async function confirmarNewkey() {
    if (nk.salvando || !nk.resultado) return;
    nk.salvando = true;
    $('nkConfirmarBtn').disabled = true;
    mostrarErro('');
    try {
        await (nk.resultado.tipo === 'cota' ? salvarCota() : publicarCota());
    } finally {
        nk.salvando = false;
        $('nkConfirmarBtn').disabled = false;
    }
}

document.addEventListener('click', (evento) => {
    const alvo = evento.target.closest('button[data-publicar]');
    if (alvo) abrirNewkey('publicar', estado.cotas.find((c) => c.id === Number(alvo.dataset.publicar)));
});
$('adicionarCotaBtn').addEventListener('click', () => abrirNewkey('adicionar', null));
$('atualizarNewkeyBtn').addEventListener('click', () =>
    abrirNewkey('atualizar', estado.cotas.find((c) => c.id === estado.cotaAberta)));
$('nkBuscarBtn').addEventListener('click', buscarNoNewkey);
$('nkPdfBtn').addEventListener('click', () => $('nkPdfInput').click());
$('nkPdfInput').addEventListener('change', (e) => {
    const arquivo = e.target.files[0];
    e.target.value = '';
    if (!arquivo) return;
    nk.busca += 1;
    $('nkBuscarBtn').disabled = false;
    situacaoDaBusca('Lendo o PDF…');
    usarExtrato(arquivo, null, nk.busca);
});
$('nkFecharBtn').addEventListener('click', fecharNewkey);
$('nkConfirmarBtn').addEventListener('click', confirmarNewkey);
$('nkAnuncio').addEventListener('submit', (e) => { e.preventDefault(); confirmarNewkey(); });
$('nkCusto').addEventListener('input', calcularEntrada);
$('nkAgio').addEventListener('input', calcularEntrada);
