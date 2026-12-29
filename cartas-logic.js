function resolverAgio(carta, parceiro, agioPadraoGlobal) {
  if (carta.agio !== null && carta.agio !== undefined) return carta.agio;
  if (parceiro && parceiro.agio_padrao !== null && parceiro.agio_padrao !== undefined) return parceiro.agio_padrao;
  return agioPadraoGlobal;
}

function formatarDataISOParaBR(isoDate) {
  const [ano, mes, dia] = isoDate.split('-');
  return `${dia}/${mes}/${ano}`;
}

const ID_OFFSET_PROPRIAS = 1000000000;

function mesclarCartas({ cartasParceiros, parceiros, cartasProprias, agioPadraoGlobal }) {
  const parceirosPorId = new Map(parceiros.map((p) => [p.id, p]));

  const doProprias = cartasProprias
    .filter((c) => !c.reservada_por && !c.vendida_em)
    .map((c) => {
      const entrada = c.entrada;
      return {
        id: c.id + ID_OFFSET_PROPRIAS,
        numero: c.numero_sequencial,
        origem: 'propria',
        credito: c.credito,
        entrada,
        prazo: c.prazo,
        parcela: c.parcela,
        vencimento: parseInt(c.vencimento.split('-')[2], 10),
        administradora: c.administradora,
        entrada_baixa: c.credito > 0 && entrada / c.credito < 0.3
      };
    });

  const doParceiros = cartasParceiros
    .filter((c) => {
      const p = parceirosPorId.get(c.parceiro_id);
      return p && p.ativo && !c.reservada_por && !c.vendida_em;
    })
    .map((c) => {
      const parceiro = parceirosPorId.get(c.parceiro_id);
      const agio = resolverAgio(c, parceiro, agioPadraoGlobal);
      const entrada = c.entrada + agio;
      return {
        id: c.id,
        numero: c.numero_sequencial,
        origem: 'parceiro',
        credito: c.credito,
        entrada,
        prazo: c.prazo,
        parcela: c.parcela,
        vencimento: parseInt(c.vencimento, 10),
        administradora: c.administradora,
        entrada_baixa: c.credito > 0 && entrada / c.credito < 0.3
      };
    });

  return [...doProprias, ...doParceiros];
}

const emCentavos = (n) => Math.round(n * 100) / 100;

function mesclarVendidas({ cartasProprias, cartasParceiros, parceiros, agioPadraoGlobal = 0 }) {
  const parceirosPorId = new Map(parceiros.map((p) => [p.id, p]));

  const doProprias = cartasProprias
    .filter((c) => c.vendida_em)
    .map((c) => ({
      numero: c.numero_sequencial,
      dbId: c.id,
      tabela: 'cartas_proprias',
      origem: 'propria',
      administradora: c.administradora,
      identificacao: `${c.grupo || ''}${c.grupo && c.cota ? ' / ' : ''}${c.cota || ''}`,
      tipo: c.tipo,
      credito: c.credito,
      entrada: c.entrada,
      custo: c.custo ?? null,
      lucro: c.custo === null || c.custo === undefined ? null : emCentavos(c.entrada - c.custo),
      prazo: c.prazo,
      parcela: c.parcela,
      vencimento: formatarDataISOParaBR(c.vencimento),
      compradoPor: c.reservada_por,
      vendidaEm: c.vendida_em
    }));

  const doParceiros = cartasParceiros
    .filter((c) => c.vendida_em)
    .map((c) => {
      const parceiro = parceirosPorId.get(c.parceiro_id);
      // O cliente paga a entrada do parceiro mais o nosso ágio.
      const agio = Number(resolverAgio(c, parceiro, agioPadraoGlobal)) || 0;
      return {
        numero: c.numero_sequencial,
        dbId: c.id,
        tabela: 'cartas_parceiros',
        origem: parceiro ? parceiro.nome : 'Parceiro',
        administradora: c.administradora,
        identificacao: c.codigo,
        tipo: c.tipo,
        credito: c.credito,
        entrada: emCentavos(c.entrada + agio),
        custo: c.entrada,
        lucro: agio,
        prazo: c.prazo,
        parcela: c.parcela,
        vencimento: c.vencimento,
        compradoPor: c.reservada_por,
        vendidaEm: c.vendida_em
      };
    });

  return [...doProprias, ...doParceiros].sort((a, b) => new Date(b.vendidaEm) - new Date(a.vendidaEm));
}

// O site do cliente consulta sempre como visitante. Com o login do admin, o
// banco devolveria também as cartas vendidas e reservadas.
function criarClientePublico(biblioteca, url, chave) {
  return biblioteca.createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'site-publico' }
  });
}

function mesDaVenda(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// mes "AAAA-MM" e origem ('propria' ou nome do parceiro); vazio não filtra.
function filtrarVendidas(vendidas, { mes, origem }) {
  return vendidas.filter((v) => (!mes || mesDaVenda(v.vendidaEm) === mes) && (!origem || v.origem === origem));
}

function resumirVendidas(vendidas) {
  const soma = (campo) => emCentavos(vendidas.reduce((total, v) => total + (Number(v[campo]) || 0), 0));
  return {
    quantidade: vendidas.length,
    credito: soma('credito'),
    entradas: soma('entrada'),
    custo: soma('custo'),
    lucro: soma('lucro'),
    semCusto: vendidas.filter((v) => v.custo === null).length
  };
}

// CSV para o Excel em português. Texto que começa como fórmula ganha apóstrofo.
function gerarCsvVendidas(vendidas) {
  const texto = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const valor = (v) => v === null || v === undefined ? '' : Number(v).toFixed(2).replace('.', ',');
  const linhas = vendidas.map((v) => [
    new Date(v.vendidaEm).toLocaleDateString('pt-BR'), v.numero ?? '', texto(v.origem === 'propria' ? 'Própria' : v.origem),
    texto(v.administradora), texto(v.identificacao), texto(v.tipo), valor(v.credito), valor(v.entrada),
    valor(v.custo), valor(v.lucro), v.prazo, valor(v.parcela), texto(v.compradoPor)
  ].join(';'));
  const cabecalho = ['Vendida em', 'Número', 'Origem', 'Administradora', 'Identificação', 'Tipo', 'Crédito', 'Entrada',
    'Custo', 'Lucro', 'Prazo', 'Parcela', 'Comprador'].join(';');
  return [cabecalho, ...linhas].join('\r\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { resolverAgio, formatarDataISOParaBR, mesclarCartas, mesclarVendidas, ID_OFFSET_PROPRIAS,
    mesDaVenda, filtrarVendidas, resumirVendidas, gerarCsvVendidas, criarClientePublico };
}
