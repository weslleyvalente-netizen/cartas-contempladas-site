const loginContainer = document.getElementById('loginContainer');
const appContainer = document.getElementById('appContainer');
const adminError = document.getElementById('adminError');
const loginError = document.getElementById('loginError');

// Quando o login expira com a aba aberta, o Supabase passa a tratar as gravações
// como anônimas e responde com erro de RLS/JWT — sem isso o admin só mostra um
// erro técnico de banco.
function erroDeSessao(mensagem) {
    return /row-level security|jwt expired|invalid jwt|not authenticated/i.test(mensagem);
}

async function voltarParaLoginPorSessao() {
    await supabaseClient.auth.signOut();
    await verificarSessao();
    mostrarErro(loginError, 'Sua sessão expirou (ou esta conta não tem permissão de administrador). Entre novamente.');
}

function mostrarErro(el, mensagem) {
    if (el === adminError && erroDeSessao(mensagem)) {
        mostrarErro(adminError, '');
        voltarParaLoginPorSessao();
        return;
    }
    el.textContent = mensagem;
    el.style.display = mensagem ? 'block' : 'none';
}

function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = String(texto);
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatarMoedaAdmin(valor) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);
}

function formatarDataAdmin(isoDate) {
    const [ano, mes, dia] = isoDate.split('-');
    return `${dia}/${mes}/${ano}`;
}

function formatarNumeroCarta(numero) {
    return numero === null || numero === undefined ? '' : `#${String(numero).padStart(2, '0')}`;
}

async function verificarSessao() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session) {
        loginContainer.style.display = 'none';
        appContainer.style.display = 'block';
        carregarTudo();
    } else {
        loginContainer.style.display = 'flex';
        appContainer.style.display = 'none';
    }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    mostrarErro(loginError, '');
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) {
        mostrarErro(loginError, 'Login inválido: ' + error.message);
        return;
    }
    verificarSessao();
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    verificarSessao();
});

async function carregarTudo() {
    await Promise.all([
        carregarParceiros(),
        carregarCartasProprias(),
        carregarCartasParceiros(),
        carregarCartasVendidas(),
        carregarConfiguracoes()
    ]);
}

// ---- Cartas Próprias ----

async function carregarCartasProprias() {
    const { data, error } = await supabaseClient
        .from('cartas_proprias')
        .select('*')
        .is('vendida_em', null)
        .order('created_at', { ascending: false });
    if (error) {
        mostrarErro(adminError, 'Erro ao carregar cartas próprias: ' + error.message);
        return;
    }
    window._cartasPropriasCache = data;
    const tbody = document.querySelector('#cartasPropriasTable tbody');
    tbody.innerHTML = data.map((c) => `
        <tr>
            <td>${formatarNumeroCarta(c.numero_sequencial)}</td>
            <td>${c.administradora}</td>
            <td>${c.grupo ? escaparHtml(c.grupo) : ''}${c.grupo && c.cota ? ' / ' : ''}${c.cota ? escaparHtml(c.cota) : ''}</td>
            <td>${c.tipo}</td>
            <td>${formatarMoedaAdmin(c.credito)}</td>
            <td><input type="number" step="0.01" value="${c.custo ?? ''}" placeholder="0,00" class="campo-custo-propria"
                       style="width: 72px;"
                       onchange="salvarCustoAgioPropria(${c.id}, this.value, this.closest('tr').querySelector('.campo-agio-propria').value)"></td>
            <td><input type="number" step="0.01" value="${c.agio ?? ''}" placeholder="0,00" class="campo-agio-propria"
                       style="width: 72px;"
                       onchange="salvarCustoAgioPropria(${c.id}, this.closest('tr').querySelector('.campo-custo-propria').value, this.value)"></td>
            <td>${formatarMoedaAdmin(c.entrada)}</td>
            <td>${c.prazo}x ${formatarMoedaAdmin(c.parcela)}</td>
            <td>${formatarDataAdmin(c.vencimento)}</td>
            <td><input type="text" value="${c.reservada_por ? escaparHtml(c.reservada_por) : ''}" placeholder="nome do cliente"
                       style="width: 120px;"
                       onchange="salvarReservaPropria(${c.id}, this.value)"></td>
            <td>
                <button class="btn btn-clear" onclick="editarCartaPropria(${c.id})">✏️</button>
                <button class="btn btn-clear" onclick="excluirCartaPropria(${c.id})">🗑️</button>
                <button class="btn btn-clear" onclick="confirmarVendaPropria(${c.id})">✅</button>
            </td>
        </tr>
    `).join('');
}

async function salvarReservaPropria(id, valor) {
    const reservada_por = valor.trim() === '' ? null : valor.trim();
    const { error } = await supabaseClient.from('cartas_proprias').update({ reservada_por }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar reserva: ' + error.message);
}

async function salvarCustoAgioPropria(id, custoStr, agioStr) {
    const custo = custoStr === '' ? null : parseFloat(custoStr);
    const agio = agioStr === '' ? null : parseFloat(agioStr);
    const registro = { custo, agio };
    if (custo !== null && agio !== null) {
        registro.entrada = custo + agio;
    }
    const { error } = await supabaseClient.from('cartas_proprias').update(registro).eq('id', id);
    if (error) {
        mostrarErro(adminError, 'Erro ao salvar custo/ágio: ' + error.message);
        return;
    }
    carregarCartasProprias();
}

async function confirmarVendaPropria(id) {
    if (!confirm('Confirmar a venda desta carta? Ela vai sair da lista disponível.')) return;
    const { error } = await supabaseClient.from('cartas_proprias').update({ vendida_em: new Date().toISOString() }).eq('id', id);
    if (error) {
        mostrarErro(adminError, 'Erro ao confirmar venda: ' + error.message);
        return;
    }
    carregarCartasProprias();
    carregarCartasVendidas();
}

// Trava contra anúncio repetido: consulta também as vendidas. Devolve o texto do
// motivo, ou '' quando pode gravar.
async function motivoDeBloqueio(registro, idAtual) {
    const { data, error } = await supabaseClient.from('cartas_proprias')
        .select('id, numero_sequencial, administradora, grupo, cota, vendida_em');
    if (error) return 'Não consegui conferir se a cota já foi anunciada: ' + error.message;
    const repetida = cartaRepetida(data, registro, idAtual);
    return repetida ? avisoDeRepetida(repetida) : '';
}

function limparEstadoImportacao() {
    document.getElementById('avisoLanceBox').innerHTML = '';
}

function sincronizarEntradaCustoAgio() {
    const custo = parseFloat(document.getElementById('cpCusto').value);
    const agio = parseFloat(document.getElementById('cpAgio').value);
    if (!isNaN(custo) && !isNaN(agio)) {
        document.getElementById('cpEntrada').value = (custo + agio).toFixed(2);
    }
}
document.getElementById('cpCusto').addEventListener('input', sincronizarEntradaCustoAgio);
document.getElementById('cpAgio').addEventListener('input', sincronizarEntradaCustoAgio);

document.getElementById('novaCartaPropriaBtn').addEventListener('click', () => {
    document.getElementById('cartaPropriaForm').reset();
    document.getElementById('cartaPropriaId').value = '';
    limparEstadoImportacao();
    document.getElementById('cartaPropriaFormBox').style.display = 'block';
});

document.getElementById('importarPdfBtn').addEventListener('click', () => {
    document.getElementById('importarPdfInput').click();
});

document.getElementById('importarPdfInput').addEventListener('change', async (e) => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    e.target.value = '';

    limparEstadoImportacao();

    let resultado;
    try {
        const texto = await extrairTextoPDF(arquivo);
        resultado = parsearExtrato(texto);
    } catch (err) {
        alert('Erro ao ler o PDF: ' + err.message);
        return;
    }

    if (!resultado.contemplada) {
        alert('⚠️ Esta cota ainda não foi contemplada. Não é possível cadastrar como carta disponível.');
        return;
    }

    const bloqueio = await motivoDeBloqueio(resultado, null);
    if (bloqueio) {
        alert('⚠️ ' + bloqueio);
        return;
    }

    document.getElementById('cartaPropriaForm').reset();
    document.getElementById('cpTipo').value = '';
    document.getElementById('cartaPropriaId').value = '';
    document.getElementById('cpAdministradora').value = resultado.administradora;
    document.getElementById('cpGrupo').value = resultado.grupo || '';
    document.getElementById('cpCota').value = resultado.cota || '';
    document.getElementById('cpCredito').value = resultado.credito;
    document.getElementById('cpPrazo').value = resultado.prazo;
    document.getElementById('cpParcela').value = resultado.parcela;
    if (resultado.vencimento) {
        const [dia, mes, ano] = resultado.vencimento.split('/');
        document.getElementById('cpVencimento').value = `${ano}-${mes}-${dia}`;
    }

    const avisoBox = document.getElementById('avisoLanceBox');
    const classeAviso = resultado.statusLance === 'pago' ? 'pago'
        : resultado.statusLance === 'indeterminado' ? 'indeterminado'
        : 'pendente';
    avisoBox.innerHTML = resultado.avisoLance
        ? `<div class="aviso-lance ${classeAviso}">${resultado.avisoLance}</div>`
        : '';

    if (resultado.custoDaCarta !== null) {
        document.getElementById('cpCusto').value = resultado.custoDaCarta.toFixed(2);
        document.getElementById('cpAgio').value = '';
        document.getElementById('cpEntrada').value = resultado.custoDaCarta.toFixed(2);
    }

    document.getElementById('cartaPropriaFormBox').style.display = 'block';
});

document.getElementById('cancelarCartaPropriaBtn').addEventListener('click', () => {
    document.getElementById('cartaPropriaFormBox').style.display = 'none';
});

function editarCartaPropria(id) {
    const carta = window._cartasPropriasCache.find((c) => c.id === id);
    if (!carta) return;
    limparEstadoImportacao();
    document.getElementById('cartaPropriaId').value = carta.id;
    document.getElementById('cpAdministradora').value = carta.administradora;
    document.getElementById('cpGrupo').value = carta.grupo || '';
    document.getElementById('cpCota').value = carta.cota || '';
    document.getElementById('cpTipo').value = carta.tipo;
    document.getElementById('cpCredito').value = carta.credito;
    document.getElementById('cpCusto').value = carta.custo ?? '';
    document.getElementById('cpAgio').value = carta.agio ?? '';
    document.getElementById('cpEntrada').value = carta.entrada;
    document.getElementById('cpPrazo').value = carta.prazo;
    document.getElementById('cpParcela').value = carta.parcela;
    document.getElementById('cpVencimento').value = carta.vencimento;
    document.getElementById('cartaPropriaFormBox').style.display = 'block';
}

async function excluirCartaPropria(id) {
    if (!confirm('Excluir esta carta?')) return;
    const { error } = await supabaseClient.from('cartas_proprias').delete().eq('id', id);
    if (error) {
        mostrarErro(adminError, 'Erro ao excluir: ' + error.message);
        return;
    }
    carregarCartasProprias();
}

document.getElementById('cartaPropriaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cartaPropriaId').value;
    const custoStr = document.getElementById('cpCusto').value;
    const agioStr = document.getElementById('cpAgio').value;
    const custo = custoStr === '' ? null : parseFloat(custoStr);
    const agio = agioStr === '' ? null : parseFloat(agioStr);
    const registro = {
        administradora: document.getElementById('cpAdministradora').value,
        grupo: document.getElementById('cpGrupo').value || null,
        cota: document.getElementById('cpCota').value || null,
        tipo: document.getElementById('cpTipo').value,
        credito: parseFloat(document.getElementById('cpCredito').value),
        custo,
        agio,
        entrada: custo !== null && agio !== null ? custo + agio : parseFloat(document.getElementById('cpEntrada').value),
        prazo: parseInt(document.getElementById('cpPrazo').value, 10),
        parcela: parseFloat(document.getElementById('cpParcela').value),
        vencimento: document.getElementById('cpVencimento').value
    };
    if (!temGrupoECota(registro)) {
        alert('Informe o grupo e a cota (só números): é o que impede anúncio repetido.');
        return;
    }
    const bloqueio = await motivoDeBloqueio(registro, id || null);
    if (bloqueio) {
        alert('⚠️ ' + bloqueio);
        return;
    }
    const query = id
        ? supabaseClient.from('cartas_proprias').update(registro).eq('id', id)
        : supabaseClient.from('cartas_proprias').insert(registro);
    const { error } = await query;
    if (error) {
        mostrarErro(adminError, /cartas_proprias_cota_unica/.test(error.message)
            ? 'Esta cota já tem anúncio (aberto ou vendido). Nada foi salvo.'
            : 'Erro ao salvar: ' + error.message);
        return;
    }
    document.getElementById('cartaPropriaFormBox').style.display = 'none';
    carregarCartasProprias();
});

// ---- Cartas Parceiros (leitura + ágio) ----

async function carregarCartasParceiros() {
    const { data, error } = await supabaseClient
        .from('cartas_parceiros')
        .select('*, parceiros(nome)')
        .is('vendida_em', null)
        .order('created_at', { ascending: false });
    if (error) {
        mostrarErro(adminError, 'Erro ao carregar cartas de parceiros: ' + error.message);
        return;
    }
    const tbody = document.querySelector('#cartasParceirosTable tbody');
    tbody.innerHTML = data.map((c) => `
        <tr>
            <td>${formatarNumeroCarta(c.numero_sequencial)}</td>
            <td>${c.parceiros ? c.parceiros.nome : ''}</td>
            <td>${escaparHtml(c.codigo)}</td>
            <td>${formatarMoedaAdmin(c.credito)}</td>
            <td>${formatarMoedaAdmin(c.entrada)}</td>
            <td>${c.prazo}x ${formatarMoedaAdmin(c.parcela)}</td>
            <td>${escaparHtml(c.vencimento)}</td>
            <td>
                <input type="number" step="0.01" value="${c.agio ?? ''}" placeholder="padrão"
                       style="width: 100px;"
                       onchange="salvarAgioCarta(${c.id}, this.value)">
            </td>
            <td><input type="text" value="${c.reservada_por ? escaparHtml(c.reservada_por) : ''}" placeholder="nome do cliente"
                       onchange="salvarReservaParceiro(${c.id}, this.value)"></td>
            <td><button class="btn btn-clear" onclick="confirmarVendaParceiro(${c.id})">✅</button></td>
        </tr>
    `).join('');
    desenharAlternarParceiros();
}

async function salvarAgioCarta(id, valor) {
    const agio = valor === '' ? null : parseFloat(valor);
    const { error } = await supabaseClient.from('cartas_parceiros').update({ agio }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar ágio: ' + error.message);
}

async function salvarReservaParceiro(id, valor) {
    const reservada_por = valor.trim() === '' ? null : valor.trim();
    const { error } = await supabaseClient.from('cartas_parceiros').update({ reservada_por }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar reserva: ' + error.message);
}

async function confirmarVendaParceiro(id) {
    if (!confirm('Confirmar a venda desta carta? Ela vai sair da lista disponível.')) return;
    const { error } = await supabaseClient.from('cartas_parceiros').update({ vendida_em: new Date().toISOString() }).eq('id', id);
    if (error) {
        mostrarErro(adminError, 'Erro ao confirmar venda: ' + error.message);
        return;
    }
    carregarCartasParceiros();
    carregarCartasVendidas();
}

// ---- Importar PDF de Parceiro ----

let linhasImportacaoParceiro = [];
let importacaoParceiroId = null;
let importacaoParceiroNome = null;
let importacaoParceiroApagarCount = 0;

document.getElementById('importarPdfParceiroBtn').addEventListener('click', () => {
    linhasImportacaoParceiro = [];
    importacaoParceiroId = null;
    importacaoParceiroNome = null;
    importacaoParceiroApagarCount = 0;
    document.getElementById('importarPdfParceiroInput').value = '';
    document.getElementById('importarPdfParceiroAviso').innerHTML = '';
    document.getElementById('importarPdfParceiroTableWrap').style.display = 'none';
    document.getElementById('confirmarImportacaoParceiroBtn').style.display = 'none';
    document.getElementById('importarPdfParceiroSelect').disabled = false;
    document.getElementById('importarPdfParceiroBox').style.display = 'block';
});

document.getElementById('cancelarImportacaoParceiroBtn').addEventListener('click', () => {
    document.getElementById('importarPdfParceiroSelect').disabled = false;
    document.getElementById('importarPdfParceiroBox').style.display = 'none';
});

document.getElementById('importarPdfParceiroInput').addEventListener('change', async (e) => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;

    const parceiroId = parseInt(document.getElementById('importarPdfParceiroSelect').value, 10);
    if (!parceiroId) {
        alert('Escolha o parceiro antes de selecionar o arquivo.');
        e.target.value = '';
        return;
    }

    let linhas;
    try {
        const texto = await extrairTextoPDF(arquivo);
        linhas = parsearTabelaParceiro(texto, new Date(), Date.now());
    } catch (err) {
        alert('Erro ao ler o PDF: ' + err.message);
        e.target.value = '';
        return;
    }

    if (linhas.length === 0) {
        alert('Nenhuma cota reconhecida neste PDF.');
        e.target.value = '';
        return;
    }

    const { data: existentes, error } = await supabaseClient
        .from('cartas_parceiros')
        .select('id, reservada_por, vendida_em')
        .eq('parceiro_id', parceiroId);
    if (error) {
        mostrarErro(adminError, 'Erro ao consultar cotas atuais: ' + error.message);
        return;
    }
    const protegidas = existentes.filter((c) => c.reservada_por || c.vendida_em).length;
    const apagar = existentes.length - protegidas;
    const nomeParceiro = document.getElementById('importarPdfParceiroSelect').selectedOptions[0].textContent;

    importacaoParceiroId = parceiroId;
    importacaoParceiroNome = nomeParceiro;
    importacaoParceiroApagarCount = apagar;

    document.getElementById('importarPdfParceiroAviso').innerHTML = `
        <div class="aviso-lance pendente">
            Isso vai apagar ${apagar} cota(s) atual(is) do ${escaparHtml(nomeParceiro)}
            (${protegidas} reservada(s)/vendida(s) ficam protegida(s)) e cadastrar
            ${linhas.length} cota(s) nova(s) desta lista.
        </div>
    `;

    linhasImportacaoParceiro = linhas.map((l) => ({ ...l, incluir: true }));
    renderizarTabelaImportacaoParceiro();
    document.getElementById('importarPdfParceiroTableWrap').style.display = 'block';
    document.getElementById('confirmarImportacaoParceiroBtn').style.display = 'inline-block';
    document.getElementById('importarPdfParceiroSelect').disabled = true;
});

function renderizarTabelaImportacaoParceiro() {
    const tbody = document.querySelector('#importarPdfParceiroTable tbody');
    tbody.innerHTML = linhasImportacaoParceiro.map((linha, i) => `
        <tr>
            <td>${linha.numeroPdf}</td>
            <td>${escaparHtml(linha.administradora)}</td>
            <td>${formatarMoedaAdmin(linha.credito)}</td>
            <td>${formatarMoedaAdmin(linha.entrada)}</td>
            <td>${linha.prazo}x ${formatarMoedaAdmin(linha.parcela)}</td>
            <td>${escaparHtml(linha.vencimento)}</td>
            <td>
                <select onchange="linhasImportacaoParceiro[${i}].tipo = this.value">
                    <option value="moto" ${linha.tipo === 'moto' ? 'selected' : ''}>moto</option>
                    <option value="carro" ${linha.tipo === 'carro' ? 'selected' : ''}>carro</option>
                </select>
            </td>
            <td><input type="checkbox" ${linha.incluir ? 'checked' : ''} onchange="linhasImportacaoParceiro[${i}].incluir = this.checked"></td>
        </tr>
    `).join('');
}

document.getElementById('confirmarImportacaoParceiroBtn').addEventListener('click', async () => {
    const parceiroId = importacaoParceiroId;
    const nomeParceiro = importacaoParceiroNome;
    const incluidas = linhasImportacaoParceiro.filter((l) => l.incluir);
    if (incluidas.length === 0) {
        alert('Nenhuma cota marcada pra importar.');
        return;
    }
    if (!confirm(`Confirma a importação de ${incluidas.length} cota(s) do ${nomeParceiro}? As cotas atuais não reservadas/vendidas deste parceiro serão apagadas.`)) return;

    const { data: apagadas, error: deleteError } = await supabaseClient
        .from('cartas_parceiros')
        .delete()
        .eq('parceiro_id', parceiroId)
        .is('reservada_por', null)
        .is('vendida_em', null)
        .select('id');
    if (deleteError) {
        alert('Erro ao apagar cotas antigas: ' + deleteError.message);
        return;
    }
    if (apagadas.length !== importacaoParceiroApagarCount) {
        alert(
            `Erro ao apagar cotas antigas: esperava apagar ${importacaoParceiroApagarCount} cota(s) do ${nomeParceiro}, ` +
            `mas ${apagadas.length} foram apagadas. A importação foi interrompida antes de cadastrar as cotas novas ` +
            `— confira as permissões (RLS) da tabela cartas_parceiros antes de tentar de novo.`
        );
        return;
    }

    const { error: insertError } = await supabaseClient
        .from('cartas_parceiros')
        .insert(incluidas.map((l) => ({
            parceiro_id: parceiroId,
            codigo: l.codigo,
            administradora: l.administradora,
            tipo: l.tipo,
            credito: l.credito,
            entrada: l.entrada,
            prazo: l.prazo,
            parcela: l.parcela,
            vencimento: l.vencimento,
            agio: null
        })));
    if (insertError) {
        alert('Erro ao cadastrar cotas novas: ' + insertError.message);
        return;
    }

    document.getElementById('importarPdfParceiroSelect').disabled = false;
    document.getElementById('importarPdfParceiroBox').style.display = 'none';
    carregarCartasParceiros();
});

// ---- Cartas Vendidas ----

// Custo e lucro abrem sempre escondidos (a tela pode estar à vista de outros).
const vendas = { todas: [], mes: null, origem: '', lucroVisivel: false };

async function carregarCartasVendidas() {
    const [propriasRes, parceirosRes, parceirosListRes, configRes] = await Promise.all([
        supabaseClient.from('cartas_proprias').select('*').not('vendida_em', 'is', null),
        supabaseClient.from('cartas_parceiros').select('*').not('vendida_em', 'is', null),
        supabaseClient.from('parceiros').select('*'),
        supabaseClient.from('configuracoes').select('valor').eq('chave', 'agio_padrao').maybeSingle()
    ]);
    const err = propriasRes.error || parceirosRes.error || parceirosListRes.error || configRes.error;
    if (err) {
        mostrarErro(adminError, 'Erro ao carregar cartas vendidas: ' + err.message);
        return;
    }
    vendas.todas = mesclarVendidas({
        cartasProprias: propriasRes.data,
        cartasParceiros: parceirosRes.data,
        parceiros: parceirosListRes.data,
        agioPadraoGlobal: Number(configRes.data?.valor) || 0
    });
    montarFiltrosDeVendidas();
    desenharVendidas();
}

function montarFiltrosDeVendidas() {
    const atual = mesDaVenda(new Date().toISOString());
    if (vendas.mes === null) vendas.mes = atual;
    const meses = [...new Set([atual, ...vendas.todas.map((v) => mesDaVenda(v.vendidaEm))])].sort().reverse();
    const nomeDoMes = (m) => {
        const [ano, mes] = m.split('-').map(Number);
        return new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    };
    const origens = [...new Set(vendas.todas.map((v) => v.origem))].sort();
    if (!origens.includes(vendas.origem)) vendas.origem = '';
    document.getElementById('vendidasMes').innerHTML = '<option value="">Todos</option>'
        + meses.map((m) => `<option value="${m}">${nomeDoMes(m)}</option>`).join('');
    document.getElementById('vendidasMes').value = vendas.mes;
    document.getElementById('vendidasOrigem').innerHTML = '<option value="">Todas</option>'
        + origens.map((o) => `<option value="${escaparHtml(o)}">${o === 'propria' ? 'Próprias' : escaparHtml(o)}</option>`).join('');
    document.getElementById('vendidasOrigem').value = vendas.origem;
}

function desenharVendidas() {
    const visiveis = filtrarVendidas(vendas.todas, vendas);
    const r = resumirVendidas(visiveis);
    const reservado = (v) => vendas.lucroVisivel ? v : '••••';
    const itens = [['Vendidas', r.quantidade], ['Crédito', formatarMoedaAdmin(r.credito)],
        ['Entradas', formatarMoedaAdmin(r.entradas)], ['Custo', reservado(formatarMoedaAdmin(r.custo))],
        ['Lucro', reservado(formatarMoedaAdmin(r.lucro))]];
    document.getElementById('vendidasResumo').innerHTML = itens
        .map(([rotulo, v]) => `<div><span>${rotulo}</span><strong>${v}</strong></div>`).join('')
        + (r.semCusto ? `<p>${r.semCusto} venda(s) sem custo cadastrado: ficam fora do custo e do lucro.</p>` : '');
    const moedaOuTraco = (v) => v === null ? '—' : formatarMoedaAdmin(v);
    document.querySelector('#cartasVendidasTable tbody').innerHTML = visiveis.length ? visiveis.map((v) => `
        <tr>
            <td>${formatarNumeroCarta(v.numero)}</td>
            <td>${v.origem === 'propria' ? 'Própria' : escaparHtml(v.origem)}</td>
            <td>${escaparHtml(v.administradora)}</td>
            <td>${escaparHtml(v.identificacao)}</td>
            <td>${v.tipo}</td>
            <td>${formatarMoedaAdmin(v.credito)}</td>
            <td>${formatarMoedaAdmin(v.entrada)}</td>
            <td>${reservado(moedaOuTraco(v.custo))}</td>
            <td>${reservado(moedaOuTraco(v.lucro))}</td>
            <td>${v.prazo}x ${formatarMoedaAdmin(v.parcela)}</td>
            <td>${escaparHtml(v.vencimento)}</td>
            <td>${v.compradoPor ? escaparHtml(v.compradoPor) : ''}</td>
            <td>${new Date(v.vendidaEm).toLocaleDateString('pt-BR')}</td>
            <td><button class="btn btn-clear" onclick="desfazerVenda(${v.dbId}, '${v.tabela}')">↩️ Desfazer</button></td>
        </tr>
    `).join('') : '<tr><td colspan="14">Nenhuma venda neste filtro.</td></tr>';
}

document.getElementById('alternarLucroBtn').addEventListener('click', (e) => {
    vendas.lucroVisivel = !vendas.lucroVisivel;
    e.currentTarget.textContent = vendas.lucroVisivel ? '🙈 Ocultar lucro' : '👁️ Mostrar lucro';
    e.currentTarget.setAttribute('aria-pressed', String(vendas.lucroVisivel));
    desenharVendidas();
});
document.getElementById('vendidasMes').addEventListener('change', (e) => { vendas.mes = e.target.value; desenharVendidas(); });
document.getElementById('vendidasOrigem').addEventListener('change', (e) => { vendas.origem = e.target.value; desenharVendidas(); });
document.getElementById('exportarVendidasBtn').addEventListener('click', () => {
    // BOM para o Excel reconhecer os acentos.
    const arquivo = new Blob(['\ufeff' + gerarCsvVendidas(filtrarVendidas(vendas.todas, vendas))], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(arquivo);
    link.download = `vendidas-${vendas.mes || 'todas'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
});

// ---- Lista de parceiros recolhida ----

const CHAVE_PARCEIROS = 'adminMostrarParceiros';

function desenharAlternarParceiros() {
    const aberta = localStorage.getItem(CHAVE_PARCEIROS) === 'sim';
    const total = document.querySelectorAll('#cartasParceirosTable tbody tr').length;
    document.getElementById('cartasParceirosWrap').style.display = aberta ? '' : 'none';
    const botao = document.getElementById('alternarParceirosBtn');
    botao.textContent = `${aberta ? 'Ocultar' : 'Mostrar'} cartas de parceiros (${total})`;
    botao.setAttribute('aria-expanded', String(aberta));
}

document.getElementById('alternarParceirosBtn').addEventListener('click', () => {
    localStorage.setItem(CHAVE_PARCEIROS, localStorage.getItem(CHAVE_PARCEIROS) === 'sim' ? 'nao' : 'sim');
    desenharAlternarParceiros();
});

async function desfazerVenda(dbId, tabela) {
    if (!confirm('Desfazer esta venda? A carta volta a ficar disponível.')) return;
    const { error } = await supabaseClient.from(tabela).update({ reservada_por: null, vendida_em: null }).eq('id', dbId);
    if (error) {
        mostrarErro(adminError, 'Erro ao desfazer venda: ' + error.message);
        return;
    }
    carregarCartasProprias();
    carregarCartasParceiros();
    carregarCartasVendidas();
}

// ---- Parceiros ----

async function carregarParceiros() {
    const { data, error } = await supabaseClient.from('parceiros').select('*').order('nome');
    if (error) {
        mostrarErro(adminError, 'Erro ao carregar parceiros: ' + error.message);
        return;
    }
    const select = document.getElementById('importarPdfParceiroSelect');
    select.innerHTML = data.map((p) => `<option value="${p.id}">${escaparHtml(p.nome)}</option>`).join('');

    const tbody = document.querySelector('#parceirosTable tbody');
    tbody.innerHTML = data.map((p) => `
        <tr>
            <td>${p.nome}</td>
            <td><input type="text" value="${p.link ?? ''}" placeholder="link"
                       onchange="salvarLinkParceiro(${p.id}, this.value)"></td>
            <td><input type="number" step="0.01" value="${p.agio_padrao ?? ''}" placeholder="padrão global"
                       style="width: 100px;"
                       onchange="salvarAgioPadraoParceiro(${p.id}, this.value)"></td>
            <td><input type="number" step="1" value="${p.faixa_inicial}"
                       style="width: 100px;"
                       onchange="salvarFaixaInicialParceiro(${p.id}, this.value)"></td>
            <td>${p.ativo ? '🟢 Ativo' : '🔴 Desligado'}</td>
            <td><button class="btn btn-clear" onclick="alternarParceiroAtivo(${p.id}, ${!p.ativo})">
                ${p.ativo ? 'Desligar todas' : 'Religar'}
            </button></td>
        </tr>
    `).join('');
}

async function salvarLinkParceiro(id, valor) {
    const { error } = await supabaseClient.from('parceiros').update({ link: valor || null }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar link: ' + error.message);
}

async function salvarAgioPadraoParceiro(id, valor) {
    const agio_padrao = valor === '' ? null : parseFloat(valor);
    const { error } = await supabaseClient.from('parceiros').update({ agio_padrao }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar ágio padrão: ' + error.message);
}

async function salvarFaixaInicialParceiro(id, valor) {
    const faixa_inicial = parseInt(valor, 10);
    if (isNaN(faixa_inicial)) {
        mostrarErro(adminError, 'Faixa inicial precisa ser um número.');
        carregarParceiros();
        return;
    }
    const { error } = await supabaseClient.from('parceiros').update({ faixa_inicial }).eq('id', id);
    if (error) mostrarErro(adminError, 'Erro ao salvar faixa inicial: ' + error.message);
}

async function alternarParceiroAtivo(id, novoValor) {
    if (!novoValor && !confirm('Desligar todas as cartas deste parceiro no site público?')) return;
    const { error } = await supabaseClient.from('parceiros').update({ ativo: novoValor }).eq('id', id);
    if (error) {
        mostrarErro(adminError, 'Erro ao atualizar parceiro: ' + error.message);
        return;
    }
    carregarParceiros();
}

// ---- Configurações ----

async function carregarConfiguracoes() {
    const { data, error } = await supabaseClient
        .from('configuracoes')
        .select('*')
        .eq('chave', 'agio_padrao')
        .single();
    if (error) {
        mostrarErro(adminError, 'Erro ao carregar configurações: ' + error.message);
        return;
    }
    document.getElementById('agioPadraoGlobalInput').value = data.valor;
}

document.getElementById('salvarConfigBtn').addEventListener('click', async () => {
    const valor = document.getElementById('agioPadraoGlobalInput').value;
    if (valor === '' || isNaN(parseFloat(valor))) {
        mostrarErro(adminError, 'Informe um valor numérico para o ágio padrão global.');
        return;
    }
    const { error } = await supabaseClient.from('configuracoes').update({ valor }).eq('chave', 'agio_padrao');
    if (error) {
        mostrarErro(adminError, 'Erro ao salvar configuração: ' + error.message);
        return;
    }
    alert('Configuração salva!');
});

verificarSessao();
