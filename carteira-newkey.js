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
    $('nkTitulo').textContent = {
        adicionar: 'Adicionar cota', atualizar: `Atualizar ${nome} pelo Newkey`, publicar: `Publicar ${nome}`,
        anuncio: `Atualizar o anúncio de ${nome}`
    }[modo];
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
    if (nk.modo === 'anuncio') return prepararAtualizacao(cota, dados, parsearExtrato(texto), posicao);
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
    if (existente && estado.cartas.get(existente.carta_propria_id)?.vendida_em === null) {
        avisos.push('Isto atualiza só a carteira. Para mudar o site de vendas, use "Atualizar anúncio".');
    }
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
    const registroNewkey = registroDoNewkey(dados, posicao, new Date().toISOString(), cota);
    const existente = anuncioExistente(cartas, cota, idsLigados());
    // Sem anúncio livre para ligar, qualquer outro desta cota (vendido, ou
    // ligado a outro cadastro) impede publicar.
    const repetida = existente ? null : cartaRepetida(cartas, extrato);
    if (repetida) return situacaoDaBusca(avisoDeRepetida(repetida), true);
    nk.resultado = { tipo: 'anuncio', existente, registroNewkey, grupo: extrato.grupo, cota: extrato.cota, administradora: extrato.administradora };
    mostrarAvisos(avisos);

    if (existente) {
        $('nkConfirmarBtn').textContent = 'Ligar a este anúncio';
        $('nkConfirmarBtn').style.display = '';
        return situacaoDaBusca(`Esta cota já tem anúncio no site (nº ${existente.numero_sequencial ?? existente.id}, `
            + `crédito ${moeda(existente.credito)}). Não vou criar outro.`);
    }
    $('nkAnuncio').reset();
    $('nkTipoGrupo').style.display = '';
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
    const mantida = nk.resultado?.tipo === 'atualizacao' && custo === '' && agio === '' ? nk.resultado.carta.entrada : null;
    $('nkEntrada').textContent = custo === '' || agio === ''
        ? (mantida === null ? '—' : `${moeda(mantida)} (sem mudança)`)
        : moeda(Math.round((Number(custo) + Number(agio)) * 100) / 100);
    if (nk.resultado?.tipo === 'atualizacao') desenharAntesDepois();
}

// ---- Atualizar anúncio ----

const camposDoFormulario = () => ({
    credito: $('nkCredito').value, prazo: $('nkPrazo').value, parcela: $('nkParcela').value,
    vencimento: $('nkVencimento').value, custo: $('nkCusto').value, agio: $('nkAgio').value
});

function desenharAntesDepois() {
    const { carta } = nk.resultado;
    const { registro } = montarAtualizacao(camposDoFormulario());
    const linhas = [['Crédito', 'credito', moeda], ['Parcela', 'parcela', moeda], ['Parcelas restantes', 'prazo', String],
        ['Vencimento', 'vencimento', data], ['Custo', 'custo', moeda], ['Entrada', 'entrada', moeda]];
    $('nkResumo').innerHTML = linhas.map(([rotulo, campo, formatar]) => {
        const antes = carta[campo] ?? null;
        const depois = registro?.[campo] ?? antes;
        const texto = (v) => v === null ? '—' : formatar(v);
        const mudou = String(antes) !== String(depois);
        return `<div><span>${rotulo}</span><strong>${escapar(mudou ? `${texto(antes)} → ${texto(depois)}` : texto(antes))}</strong></div>`;
    }).join('');
    $('nkResumo').style.display = '';
}

async function prepararAtualizacao(cota, dados, extrato, posicao) {
    const erro = conferirExtrato(cota, extrato);
    if (erro) return situacaoDaBusca(erro, true);
    const busca = nk.busca;
    // Relê o anúncio: pode ter mudado no admin desde que a tela foi aberta.
    const carta = await banco(supabaseClient.from('cartas_proprias').select('*').eq('id', cota.carta_propria_id).maybeSingle());
    if (busca !== nk.busca) return;
    if (!carta || carta === true) return situacaoDaBusca('Não encontrei o anúncio desta cota.', true);
    if (carta.vendida_em) return situacaoDaBusca('Este anúncio já está como vendido. Nada foi alterado.', true);
    if (carta.grupo && carta.cota && !mesmaCota(carta, cota)) {
        return situacaoDaBusca(`O anúncio ligado é de outra cota (${carta.grupo}/${carta.cota}). `
            + 'Corrija em "Carta anunciada no site".', true);
    }

    const sugestao = sugerirAtualizacao(carta, extrato);
    const avisos = avisosDaPublicacao(cota, extrato, posicao, dados);
    if (sugestao.aviso) avisos.unshift(sugestao.aviso);
    if (!titularDoNome(dados.nome, estado.titulares)) {
        avisos.unshift(`⚠️ No Newkey a cota está em nome de "${dados.nome}", que não é um titular ativo.`);
    }
    if (carta.reservada_por) {
        avisos.unshift(`⚠️ Carta reservada para ${carta.reservada_por}. A reserva continua; avise se os valores mudarem.`);
    }
    mostrarAvisos(avisos);

    const registroNewkey = registroDoNewkey(dados, posicao, new Date().toISOString(), cota);
    $('nkAnuncio').reset();
    $('nkTipoGrupo').style.display = 'none';
    $('nkCredito').value = sugestao.credito ?? '';
    $('nkPrazo').value = sugestao.prazo ?? '';
    $('nkParcela').value = sugestao.parcela ?? '';
    $('nkVencimento').value = sugestao.vencimento || '';
    $('nkCusto').value = sugestao.custo === null ? '' : sugestao.custo.toFixed(2);
    $('nkAgio').value = sugestao.agio === null ? '' : sugestao.agio;
    nk.resultado = { tipo: 'atualizacao', carta, registroNewkey };
    calcularEntrada();
    $('nkAnuncio').style.display = '';
    $('nkConfirmarBtn').textContent = 'Atualizar anúncio';
    $('nkConfirmarBtn').style.display = '';
    situacaoDaBusca('Confira o antes e depois. O site só muda quando você clicar.');
}

async function atualizarAnuncio() {
    const cota = cotaDaTela();
    const { carta, registroNewkey } = nk.resultado;
    const { registro, erro } = montarAtualizacao(camposDoFormulario());
    if (erro) return situacaoDaBusca(erro, true);
    const gravada = await banco(supabaseClient.from('cartas_proprias').update(registro)
        .eq('id', carta.id).is('vendida_em', null).select('id'));
    if (!gravada) return;
    if (!gravada.length) return situacaoDaBusca('O anúncio foi vendido ou apagado nesse meio tempo. Nada foi alterado.', true);
    const naCarteira = await banco(supabaseClient.from('carteira_cotas').update(registroNewkey).eq('id', cota.id));
    const nome = `${cota.grupo}/${cota.cota}`;
    fecharNewkey();
    await carregarTudo();
    mostrarAviso(naCarteira ? `Anúncio da cota ${nome} atualizado no site.`
        : `Anúncio da cota ${nome} atualizado no site, mas não consegui atualizar a carteira.`);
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
        const atuais = await banco(supabaseClient.from('cartas_proprias')
            .select('id, numero_sequencial, administradora, grupo, cota, vendida_em'));
        if (!atuais) return;
        const repetida = cartaRepetida(atuais, registro);
        if (repetida) {
            await carregarTudo();
            return situacaoDaBusca(`${avisoDeRepetida(repetida)} Feche e abra o Publicar de novo.`, true);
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
        await { cota: salvarCota, anuncio: publicarCota, atualizacao: atualizarAnuncio }[nk.resultado.tipo]();
    } finally {
        nk.salvando = false;
        $('nkConfirmarBtn').disabled = false;
    }
}

document.addEventListener('click', (evento) => {
    const alvo = evento.target.closest('button[data-publicar], button[data-anuncio]');
    if (!alvo) return;
    const modo = alvo.dataset.publicar ? 'publicar' : 'anuncio';
    abrirNewkey(modo, estado.cotas.find((c) => c.id === Number(alvo.dataset.publicar || alvo.dataset.anuncio)));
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
['nkCredito', 'nkPrazo', 'nkParcela', 'nkVencimento'].forEach((id) => $(id).addEventListener('input', () => {
    if (nk.resultado?.tipo === 'atualizacao') desenharAntesDepois();
}));
$('nkCusto').addEventListener('input', calcularEntrada);
$('nkAgio').addEventListener('input', calcularEntrada);
