// Tela da Carteira Própria. As regras ficam em carteira-logic.js.

const estado = {
    titulares: [], cotas: [], cartas: new Map(), lancamentos: [], ultimaImportacao: null,
    aba: 'carteira', titularFiltro: '', cotaAberta: null, importacaoPendente: null
};

const $ = (id) => document.getElementById(id);

const ROTULO_SITUACAO = {
    a_confirmar: 'A confirmar', excluida: 'Excluída', a_contemplar: 'A contemplar', a_publicar: 'Contemplada',
    entregue: 'Bem entregue', a_venda: 'À venda', vendida: 'Vendida', cancelada: 'Cancelada',
    lance_a_pagar: 'Lance a pagar', conferir: 'Conferir no Newkey', transferida: 'Transferida'
};
const ROTULO_CONTEMPLACAO = {
    contemplada: 'Contemplada', lance_a_pagar: 'Lance a pagar', desclassificada: 'Desclassificada',
    nao_contemplada: 'Não contemplada'
};
const EM_CARTEIRA = ['a_contemplar', 'lance_a_pagar', 'conferir', 'a_publicar', 'entregue', 'a_venda'];
const ROTULO_PENDENCIA = {
    lance: 'Pagar lance', anuncio: 'Anúncio', conferir: 'Conferir', atraso: 'Atraso', vencendo: 'A vencer', contemplacao_nova: 'Contemplou', a_publicar: 'A publicar',
    ausente: 'Conferir', desatualizada: 'Desatualizado', a_confirmar: 'Confirmar', transferida: 'Transferida'
};
const ROTULO_LANCAMENTO = { aquisicao: 'Aquisição', parcela: 'Parcela', lance: 'Lance', outro: 'Outro', venda: 'Venda' };
const ROTULO_CAMPO = {
    valor_bem: 'Valor do bem', data_contemplacao: 'Contemplação', data_entrega: 'Entrega do bem',
    data_cancelamento: 'Cancelamento', parcelas_pagas: 'Parcelas pagas', parcelas_a_pagar: 'Parcelas a pagar',
    parcelas_atraso: 'Parcelas em atraso', data_vencimento: 'Vencimento', portal_situacao: 'Confirmado no Newkey',
    portal_data: 'Contemplação no Newkey', portal_entrega: 'Entrega no Newkey', portal_parcela_valor: 'Valor da parcela',
    portal_lance_valor: 'Boleto do lance', portal_lance_vencimento: 'Vencimento do lance', transferida_em: 'Transferida'
};
const ABAS = [
    ['carteira', 'Em carteira', (s) => EM_CARTEIRA.includes(s)],
    ['a_confirmar', 'A confirmar', (s) => s === 'a_confirmar'],
    ['a_contemplar', 'A contemplar', (s) => s === 'a_contemplar'],
    ['lance_a_pagar', 'Lance a pagar', (s) => s === 'lance_a_pagar'],
    ['conferir', 'Conferir no Newkey', (s) => s === 'conferir'],
    ['a_publicar', 'Contempladas a publicar', (s) => s === 'a_publicar'],
    ['a_venda', 'À venda', (s) => s === 'a_venda'],
    ['vendida', 'Vendidas', (s) => s === 'vendida'],
    ['transferida', 'Transferidas', (s) => s === 'transferida'],
    ['cancelada', 'Canceladas', (s) => s === 'cancelada'],
    ['excluida', 'Excluídas', (s) => s === 'excluida']
];

function escapar(texto) {
    const div = document.createElement('div');
    div.textContent = String(texto ?? '');
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const moeda = (v) => v === null || v === undefined ? '—'
    : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
const data = (iso) => iso ? formatarDataBr(iso) : '—';
const hojeIso = () => new Date().toLocaleDateString('sv-SE');
const nomeTitular = (id) => (estado.titulares.find((t) => t.id === id) || {}).nome || '—';
const situacao = (cota) => situacaoDaCota(cota, estado.cartas.get(cota.carta_propria_id));

function mostrarSemSessao(mensagem) {
    $('appContainer').style.display = 'none';
    $('semSessao').style.display = 'flex';
    if (mensagem) $('semSessaoMensagem').textContent = mensagem;
}

function mostrarErro(mensagem) {
    if (/row-level security|jwt expired|invalid jwt|not authenticated|permission denied/i.test(mensagem)) {
        mostrarSemSessao('Sua sessão expirou (ou esta conta não tem permissão de administrador). Entre novamente.');
        return;
    }
    if (/carteira_\w+/.test(mensagem) && /does not exist|not find|schema cache/i.test(mensagem)) {
        mensagem = 'As tabelas da carteira ainda não foram criadas no banco (arquivo supabase/carteira.sql).';
    }
    if (/cartas_proprias_cota_unica/.test(mensagem)) {
        mensagem = 'Esta cota já tem anúncio (aberto ou vendido). Nada foi publicado.';
    }
    $('carteiraErro').textContent = mensagem;
    $('carteiraErro').style.display = mensagem ? 'block' : 'none';
}

function mostrarAviso(mensagem) {
    $('carteiraAviso').textContent = mensagem;
    $('carteiraAviso').style.display = mensagem ? 'block' : 'none';
}

// Executa uma operação no banco e devolve os dados, ou null mostrando o erro.
async function banco(consulta) {
    const { data: dados, error } = await consulta;
    if (error) {
        mostrarErro(error.message);
        return null;
    }
    return dados ?? true;
}

async function carregarTudo() {
    mostrarErro('');
    const [titulares, cotas, cartas, lancamentos, importacoes] = await Promise.all([
        banco(supabaseClient.from('carteira_titulares').select('*').order('nome')),
        banco(supabaseClient.from('carteira_cotas').select('*').order('grupo').order('cota')),
        banco(supabaseClient.from('cartas_proprias').select('id, administradora, grupo, cota, credito, vencimento, vendida_em, numero_sequencial')),
        banco(supabaseClient.from('carteira_lancamentos').select('*').order('data')),
        banco(supabaseClient.from('carteira_sincronizacoes').select('*').order('created_at', { ascending: false }).limit(1))
    ]);
    if (!titulares || !cotas || !cartas || !lancamentos || !importacoes) return;
    estado.titulares = titulares;
    estado.cotas = cotas;
    estado.cartas = new Map(cartas.map((c) => [c.id, c]));
    estado.lancamentos = lancamentos;
    estado.ultimaImportacao = importacoes[0] || null;
    await ligarAnuncios();
    desenhar();
}

async function ligarAnuncios() {
    for (const { cotaId, cartaId } of ligacoesAutomaticas(estado.cotas, [...estado.cartas.values()])) {
        const ligada = await banco(supabaseClient.from('carteira_cotas')
            .update({ carta_propria_id: cartaId }).eq('id', cotaId));
        if (ligada) estado.cotas.find((c) => c.id === cotaId).carta_propria_id = cartaId;
    }
}

// Texto da coluna Contemplação: o que o Newkey confirmou, ou a data da planilha.
function textoContemplacao(cota) {
    const estadoAtual = contemplacaoDaCota(cota);
    const dataAtual = cota.portal_data || cota.data_contemplacao;
    if (estadoAtual === 'desclassificada') return 'Desclassificada';
    if (estadoAtual === 'conferir') return `${data(cota.data_contemplacao)} (só na planilha)`;
    if (estadoAtual === 'nao_contemplada' || !dataAtual) return '—';
    const tipo = cota.portal_tipo
        || (cota.tipo_contemplacao ? (cota.tipo_contemplacao === 'SO' ? 'sorteio' : 'lance') : '');
    return `${data(dataAtual)}${tipo ? ` (${tipo})` : ''}`;
}

function textoConfirmacao(cota) {
    if (!cota.portal_situacao) return 'Ainda não conferida';
    return `${ROTULO_CONTEMPLACAO[cota.portal_situacao]} em ${new Date(cota.portal_consultado_em).toLocaleDateString('pt-BR')}`;
}

function cotasFiltradas() {
    const filtro = Number(estado.titularFiltro);
    return filtro ? estado.cotas.filter((c) => c.titular_id === filtro) : estado.cotas;
}

function desenhar() {
    desenharFiltro();
    desenharPendencias();
    desenharIndicadores();
    desenharCotas();
    desenharTitulares();
    desenharDetalhe();
    const u = estado.ultimaImportacao;
    $('ultimaImportacao').textContent = u
        ? `Dados do portal de ${new Date(u.data_dados).toLocaleString('pt-BR')}`
        : 'Nenhuma planilha importada ainda';
}

function desenharFiltro() {
    $('filtroTitular').innerHTML = '<option value="">Todos</option>' + estado.titulares.map((t) =>
        `<option value="${t.id}">${escapar(t.nome)}${t.ativo ? '' : ' (desativado)'}</option>`).join('');
    $('filtroTitular').value = estado.titularFiltro;
}

function desenharPendencias() {
    const cotas = cotasFiltradas();
    const pendencias = montarPendencias(cotas, estado.cartas, hojeIso());
    const porId = new Map(cotas.map((c) => [c.id, c]));
    $('listaPendencias').innerHTML = pendencias.length ? pendencias.map((p) => {
        const cota = porId.get(p.cotaId);
        const alvo = cota
            ? `<button class="carteira-link" data-abrir="${cota.id}">${escapar(cota.grupo)}/${escapar(cota.cota)}</button> <span>${escapar(nomeTitular(cota.titular_id))}</span>`
            : '';
        const irPara = p.tipo === 'a_confirmar' ? ' <button class="carteira-link" data-aba="a_confirmar">ver</button>' : '';
        return `<li class="pendencia-${p.tipo}"><strong>${ROTULO_PENDENCIA[p.tipo]}</strong> ${alvo} <span>${escapar(p.texto)}</span>${irPara}</li>`;
    }).join('') : '<li>Nada pendente.</li>';
}

function desenharIndicadores() {
    const r = calcularResumo(cotasFiltradas(), estado.cartas, estado.lancamentos);
    const itens = [
        ['Cotas na carteira', r.confirmadas], ['Crédito total', moeda(r.credito)], ['Capital investido', moeda(r.investido)],
        ['Com atraso', r.emAtraso], ['Contempladas', r.contempladas], ['A publicar', r.aPublicar],
        ['À venda', r.aVenda], ['Vendidas', r.vendidas]
    ];
    $('indicadores').innerHTML = itens.map(([rotulo, valor]) =>
        `<div class="carteira-indicador"><span>${rotulo}</span><strong>${valor}</strong></div>`).join('');
}

function desenharCotas() {
    const cotas = cotasFiltradas();
    $('abas').innerHTML = ABAS.map(([chave, rotulo, filtro]) =>
        `<button class="btn ${estado.aba === chave ? 'btn-primary' : 'btn-clear'}" data-aba="${chave}">${rotulo} (${cotas.filter((c) => filtro(situacao(c))).length})</button>`).join('');

    const [, , filtro] = ABAS.find(([chave]) => chave === estado.aba);
    const visiveis = cotas.filter((c) => filtro(situacao(c)));
    document.querySelector('#cotasTable tbody').innerHTML = visiveis.length ? visiveis.map((c) => {
        const s = situacao(c);
        const acoes = s === 'a_confirmar'
            ? `<button class="btn btn-primary" data-vinculo="confirmada" data-id="${c.id}">É da carteira</button>
               <button class="btn btn-clear" data-vinculo="excluida" data-id="${c.id}">Não é</button>`
            : s === 'excluida'
                ? `<button class="btn btn-clear" data-vinculo="a_confirmar" data-id="${c.id}">Rever</button>`
                : `${s === 'a_publicar' ? `<button class="btn btn-primary" data-publicar="${c.id}">Publicar</button> ` : ''}${s === 'a_venda' ? `<button class="btn btn-clear" data-anuncio="${c.id}">Atualizar anúncio</button> ` : ''}<button class="btn btn-clear" data-abrir="${c.id}">Abrir</button>
                   <button class="btn btn-clear" data-vinculo="excluida" data-id="${c.id}">Tirar</button>`;
        const contemplacao = textoContemplacao(c);
        return `<tr>
            <td>${escapar(c.grupo)}/${escapar(c.cota)}</td>
            <td>${escapar(nomeTitular(c.titular_id))}</td>
            <td>${escapar(c.bem || '—')}</td>
            <td>${moeda(c.valor_bem)}</td>
            <td>${c.parcelas_pagas ?? '—'} / ${c.parcelas_a_pagar ?? '—'}</td>
            <td class="${c.parcelas_atraso > 0 ? 'carteira-alerta' : ''}">${c.parcelas_atraso || '—'}</td>
            <td>${data(c.data_vencimento)}</td>
            <td>${escapar(contemplacao)}</td>
            <td>${ROTULO_SITUACAO[s]}</td>
            <td class="carteira-acoes">${acoes}</td>
        </tr>`;
    }).join('') : '<tr><td colspan="10">Nenhuma cota nesta lista.</td></tr>';
}

function desenharTitulares() {
    document.querySelector('#titularesTable tbody').innerHTML = estado.titulares.length ? estado.titulares.map((t) => `<tr>
        <td>${escapar(t.nome)}</td>
        <td>${t.nomes_portal.map(escapar).join('<br>')}</td>
        <td>${t.ativo ? 'Ativo' : 'Desativado'}</td>
        <td class="carteira-acoes">
            <button class="btn btn-clear" data-editar-titular="${t.id}">Editar</button>
            <button class="btn btn-clear" data-alternar-titular="${t.id}">${t.ativo ? 'Desativar' : 'Ativar'}</button>
        </td>
    </tr>`).join('') : '<tr><td colspan="4">Cadastre os titulares antes de importar a planilha.</td></tr>';
}

function desenharDetalhe() {
    const cota = estado.cotas.find((c) => c.id === estado.cotaAberta);
    $('detalheBox').style.display = cota ? 'block' : 'none';
    if (!cota) return;

    $('publicarDetalheBtn').style.display = situacao(cota) === 'a_publicar' ? '' : 'none';
    $('publicarDetalheBtn').dataset.publicar = cota.id;
    $('anuncioDetalheBtn').style.display = situacao(cota) === 'a_venda' ? '' : 'none';
    $('anuncioDetalheBtn').dataset.anuncio = cota.id;
    $('detalheTitulo').textContent = `Cota ${cota.grupo}/${cota.cota} — ${nomeTitular(cota.titular_id)}`;
    const dados = [
        ['Situação', ROTULO_SITUACAO[situacao(cota)]], ['Contrato', cota.contrato], ['Bem', cota.bem || '—'],
        ['Valor do bem', moeda(cota.valor_bem)], ['Pago à administradora', moeda(cota.valor_pago_adm)],
        ['Parcelas pagas / restantes', `${cota.parcelas_pagas ?? '—'} / ${cota.parcelas_a_pagar ?? '—'}`],
        ['Em atraso', cota.parcelas_atraso || 0], ['Vencimento', data(cota.data_vencimento)],
        ['Valor da parcela', moeda(cota.portal_parcela_valor)], ['Próxima assembleia', data(cota.portal_assembleia)],
        ['Contemplação', textoContemplacao(cota)], ['Conferido no Newkey', textoConfirmacao(cota)],
        ['Entrega do bem', data(cota.data_entrega || cota.portal_entrega)],
        ['Encerramento do grupo', data(cota.data_encerramento)],
        ['Atualizado em', cota.ultima_sincronizacao ? new Date(cota.ultima_sincronizacao).toLocaleString('pt-BR') : '—']
    ];
    $('detalheDados').innerHTML = dados.map(([r, v]) => `<div><span>${r}</span><strong>${escapar(v)}</strong></div>`).join('');

    $('detConfirmacao').value = '';
    $('detLanceValor').value = cota.portal_lance_valor ?? '';
    $('detLanceVencimento').value = cota.portal_lance_vencimento || '';
    $('detEstrategia').value = cota.estrategia || '';
    $('detObservacoes').value = cota.observacoes || '';
    const ligadas = new Set(estado.cotas.filter((c) => c.id !== cota.id).map((c) => c.carta_propria_id));
    $('detCarta').innerHTML = '<option value="">Nenhuma</option>' + [...estado.cartas.values()]
        .filter((c) => !ligadas.has(c.id))
        .map((c) => `<option value="${c.id}">${escapar([c.administradora, c.grupo && `grupo ${c.grupo}`, c.cota && `cota ${c.cota}`, moeda(c.credito)].filter(Boolean).join(' · '))}${c.vendida_em ? ' (vendida)' : ''}</option>`)
        .join('');
    $('detCarta').value = cota.carta_propria_id || '';

    const lancamentos = estado.lancamentos.filter((l) => l.cota_id === cota.id);
    $('detalheInvestido').textContent = moeda(lancamentos.filter((l) => l.tipo !== 'venda')
        .reduce((soma, l) => soma + Number(l.valor), 0));
    document.querySelector('#lancamentosTable tbody').innerHTML = lancamentos.length ? lancamentos.map((l) => `<tr>
        <td>${data(l.data)}</td><td>${ROTULO_LANCAMENTO[l.tipo]}</td><td>${moeda(l.valor)}</td>
        <td>${escapar(l.descricao || '')}</td>
        <td><button class="btn btn-clear" data-apagar-lancamento="${l.id}">Apagar</button></td>
    </tr>`).join('') : '<tr><td colspan="5">Nenhum lançamento. Registre o que você pagou pela cota.</td></tr>';
}

async function abrirDetalhe(id) {
    estado.cotaAberta = id;
    desenharDetalhe();
    $('detalheHistorico').innerHTML = '<li>Carregando…</li>';
    $('detalheBox').scrollIntoView({ behavior: 'smooth' });
    const alteracoes = await banco(supabaseClient.from('carteira_alteracoes').select('*')
        .eq('cota_id', id).order('created_at', { ascending: false }));
    if (!alteracoes || estado.cotaAberta !== id) return;
    const valor = (v) => v === null || v === undefined ? 'vazio' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatarDataBr(v) : v;
    $('detalheHistorico').innerHTML = alteracoes.length ? alteracoes.map((a) =>
        `<li>${new Date(a.created_at).toLocaleDateString('pt-BR')} — ${ROTULO_CAMPO[a.campo] || escapar(a.campo)}: ${escapar(valor(a.de))} → ${escapar(valor(a.para))}</li>`).join('')
        : '<li>Sem mudanças registradas.</li>';
}

// ---- Importação da planilha ----

async function prepararImportacao(arquivo) {
    mostrarErro('');
    mostrarAviso('');
    if (!estado.titulares.some((t) => t.ativo)) {
        mostrarErro('Cadastre pelo menos um titular ativo antes de importar.');
        return;
    }
    let itens;
    let selecionadas;
    try {
        const livro = XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
        const planilha = recalcularArea(livro.Sheets[livro.SheetNames[0]]);
        itens = lerPlanilha(XLSX.utils.sheet_to_json(planilha, { header: 1, raw: true, defval: '' }));
        selecionadas = selecionarCotas(itens, estado.titulares);
    } catch (e) {
        mostrarErro(e.message);
        return;
    }
    if (!selecionadas.length) {
        mostrarErro('Nenhuma cota dos titulares ativos nesta planilha. Confira os nomes cadastrados. Nada foi alterado.');
        return;
    }
    const semCota = estado.titulares.filter((t) => t.ativo && !selecionadas.some((s) => s.titular_id === t.id));
    const dataDados = new Date(arquivo.lastModified);
    estado.importacaoPendente = { cotas: selecionadas, arquivo: arquivo.name, dataDados: dataDados.toISOString() };
    $('importacaoResumo').textContent =
        `${arquivo.name} (baixada em ${dataDados.toLocaleDateString('pt-BR')}): ${itens.length} linhas, ${selecionadas.length} dos titulares ativos ` +
        `(${selecionadas.filter((s) => s.ativa).length} ativas). Só essas são enviadas ao banco.` +
        (semCota.length ? ` Atenção: nenhuma cota encontrada para ${semCota.map((t) => t.nome).join(', ')}.` : '');
    $('importacaoBox').style.display = 'block';
}

function cancelarImportacao() {
    estado.importacaoPendente = null;
    $('importacaoBox').style.display = 'none';
    $('importarPlanilhaInput').value = '';
}

async function confirmarImportacao() {
    const pendente = estado.importacaoPendente;
    if (!pendente) return;
    $('confirmarImportacaoBtn').disabled = true;
    const r = await banco(supabaseClient.rpc('carteira_importar', {
        p_cotas: pendente.cotas, p_arquivo: pendente.arquivo, p_data_dados: pendente.dataDados
    }));
    $('confirmarImportacaoBtn').disabled = false;
    if (!r) return;
    cancelarImportacao();
    await carregarTudo();
    mostrarAviso(`Importação concluída: ${r.novas} nova(s), ${r.atualizadas} atualizada(s), ${r.ausentes} não encontrada(s) na planilha.`);
}

// ---- Ações ----

async function mudarVinculo(id, vinculo) {
    mostrarErro('');
    const atual = estado.cotas.find((c) => c.id === id);
    if (vinculo === 'excluida' && atual.vinculo === 'confirmada' &&
        !window.confirm(`Tirar a cota ${atual.grupo}/${atual.cota} da carteira? Os dados e anotações dela serão apagados.`)) return;
    if (!await banco(supabaseClient.from('carteira_cotas').update({ vinculo }).eq('id', id))) return;
    if (estado.cotaAberta === id && vinculo !== 'confirmada') estado.cotaAberta = null;
    await carregarTudo();
    if (vinculo === 'a_confirmar') mostrarAviso('Cota voltou para "A confirmar". Importe a planilha para preencher os dados dela.');
}

function editarTitular(id) {
    const t = estado.titulares.find((x) => x.id === id);
    $('titId').value = t ? t.id : '';
    $('titNome').value = t ? t.nome : '';
    $('titPortal').value = t ? t.nomes_portal.join('\n') : '';
    if (t) $('titularForm').scrollIntoView({ behavior: 'smooth' });
}

async function salvarTitular(evento) {
    evento.preventDefault();
    mostrarErro('');
    const nomes = $('titPortal').value.split('\n').map((n) => n.trim()).filter(Boolean);
    const registro = { nome: $('titNome').value.trim(), nomes_portal: nomes };
    if (!registro.nome || !nomes.length) {
        mostrarErro('Preencha o nome de exibição e o nome no portal.');
        return;
    }
    const id = Number($('titId').value);
    const tabela = supabaseClient.from('carteira_titulares');
    if (!await banco(id ? tabela.update(registro).eq('id', id) : tabela.insert(registro))) return;
    editarTitular(null);
    await carregarTudo();
}

async function salvarDetalhe(evento) {
    evento.preventDefault();
    const cota = estado.cotas.find((c) => c.id === estado.cotaAberta);
    const registro = {
        ...registroDaConfirmacao(cota, {
            situacao: $('detConfirmacao').value,
            lanceValor: $('detLanceValor').value,
            lanceVencimento: $('detLanceVencimento').value
        }, new Date().toISOString()),
        estrategia: $('detEstrategia').value || null,
        observacoes: $('detObservacoes').value.trim() || null,
        carta_propria_id: Number($('detCarta').value) || null
    };
    if (!await banco(supabaseClient.from('carteira_cotas').update(registro).eq('id', estado.cotaAberta))) return;
    await carregarTudo();
    mostrarAviso('Cota salva.');
}

async function salvarLancamento(evento) {
    evento.preventDefault();
    const registro = {
        cota_id: estado.cotaAberta, tipo: $('lanTipo').value, data: $('lanData').value,
        valor: Number($('lanValor').value), descricao: $('lanDescricao').value.trim() || null
    };
    if (!await banco(supabaseClient.from('carteira_lancamentos').insert(registro))) return;
    $('lancamentoForm').reset();
    await carregarTudo();
}

document.addEventListener('click', async (evento) => {
    const alvo = evento.target.closest('button');
    if (!alvo) return;
    const d = alvo.dataset;
    if (d.abrir) return abrirDetalhe(Number(d.abrir));
    if (d.aba) {
        estado.aba = d.aba;
        desenharCotas();
        return;
    }
    if (d.vinculo) return mudarVinculo(Number(d.id), d.vinculo);
    if (d.editarTitular) return editarTitular(Number(d.editarTitular));
    if (d.alternarTitular) {
        const t = estado.titulares.find((x) => x.id === Number(d.alternarTitular));
        if (await banco(supabaseClient.from('carteira_titulares').update({ ativo: !t.ativo }).eq('id', t.id))) await carregarTudo();
        return;
    }
    if (d.apagarLancamento) {
        if (!window.confirm('Apagar este lançamento? Não dá para desfazer.')) return;
        if (await banco(supabaseClient.from('carteira_lancamentos').delete().eq('id', Number(d.apagarLancamento)))) await carregarTudo();
    }
});

$('filtroTitular').addEventListener('change', (e) => {
    estado.titularFiltro = e.target.value;
    desenhar();
});
$('importarPlanilhaBtn').addEventListener('click', () => $('importarPlanilhaInput').click());
$('importarPlanilhaInput').addEventListener('change', (e) => {
    if (e.target.files[0]) prepararImportacao(e.target.files[0]);
});
$('confirmarImportacaoBtn').addEventListener('click', confirmarImportacao);
$('cancelarImportacaoBtn').addEventListener('click', cancelarImportacao);
$('titularForm').addEventListener('submit', salvarTitular);
$('cancelarTitularBtn').addEventListener('click', () => editarTitular(null));
$('detalheForm').addEventListener('submit', salvarDetalhe);
$('lancamentoForm').addEventListener('submit', salvarLancamento);
$('fecharDetalheBtn').addEventListener('click', () => {
    estado.cotaAberta = null;
    desenharDetalhe();
});
$('logoutBtn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    mostrarSemSessao();
});

(async () => {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return mostrarSemSessao();
    $('appContainer').style.display = 'block';
    await carregarTudo();
})();
