// Lê, do texto do extrato do Newkey, o que a carteira guarda sobre uma cota.
// Funções puras, sem DOM nem banco.

const normalizarNomeDoPortal = typeof module !== 'undefined'
  ? require('./carteira-logic.js').normalizarNome
  : (nome) => normalizarNome(nome);

function dataDoPortal(texto) {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(texto || '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function valorDoExtrato(texto) {
  return texto ? Number(texto.replace(/\./g, '').replace(',', '.')) : null;
}

function achado(texto, regex) {
  const m = regex.exec(texto);
  return m ? m[1] : null;
}

function trecho(texto, inicio, fim) {
  const i = texto.indexOf(inicio);
  if (i === -1) return '';
  const j = texto.indexOf(fim, i + inicio.length);
  return texto.slice(i + inicio.length, j === -1 ? undefined : j);
}

// Boletos de lance ainda em aberto: linhas "RECBTO LANCE" da seção Pendência.
function lancePendente(texto) {
  const pendencia = trecho(texto, 'Pendência', 'Valores / Percentuais Pagos');
  const linhas = [...pendencia.matchAll(
    /RECBTO\.?\s*LANCE[^\n]*?(\d{2}\/\d{2}\/\d{4})[^\n]*?R\$\s*[\d.,]+\s*R\$\s*([\d.,]+)/gi)];
  if (!linhas.length) return null;
  const valor = linhas.reduce((soma, l) => soma + valorDoExtrato(l[2]), 0);
  return { valor: Math.round(valor * 100) / 100, vencimento: linhas.map((l) => dataDoPortal(l[1])).sort()[0] };
}

// "DEBITO LANCE" já pago na Conta Corrente: o lance diluído sai do crédito, então
// não conta como dinheiro pago à administradora.
function debitoLancePago(texto) {
  const conta = trecho(texto, 'Conta Corrente', 'Pendência');
  const m = /DEBITO\.?\s*LANCE[^\n]*?R\$\s*[\d.,]+\s*R\$\s*([\d.,]+)/i.exec(conta);
  return m ? valorDoExtrato(m[1]) : 0;
}

function pagoAdministradora(texto) {
  const total = valorDoExtrato(achado(texto, /Valores \/ Percentuais Pagos[\s\S]*?^TOTAL R\$ ?([\d.,]+)/m));
  return total === null ? null : Math.round((total - debitoLancePago(texto)) * 100) / 100;
}

function lerDadosDoExtrato(bruto) {
  // O PDF do portal sai com espaços repetidos e no começo das linhas.
  const texto = bruto.replace(/[ \t]+/g, ' ').replace(/^ | $/gm, '');
  const topo = /^Grupo:\s*(\d+)\s+Cota:\s*(\d+)-(\d+)\s+(.+?)\s+Contrato:\s*(\d+)/m.exec(texto);
  if (!topo) return null;
  const bem = /^Bem:\s*(.+?)\s+Valor Crédito:\s*R\$\s*([\d.,]+)/m.exec(texto);
  const contemplacao = dataDoPortal(achado(texto, /Dt\.\s*Contempla[cç][aã]o:\s*(\d{2}\/\d{2}\/\d{4})/i));
  const tipo = achado(texto, /Tipo Contempl\.:\s*(\S+)/i);
  const inteiroDe = (regex) => {
    const v = achado(texto, regex);
    return v === null ? null : Math.round(valorDoExtrato(v));
  };
  return {
    grupo: topo[1].padStart(6, '0'),
    cota: String(Number(topo[2])),
    versao: topo[3],
    nome: topo[4].trim(),
    contrato: topo[5],
    produto: inteiroDe(/(?<!Sub)Produto:\s*(\d{6})/),
    bem: bem ? bem[1].trim() : null,
    valor_bem: bem ? valorDoExtrato(bem[2]) : null,
    data_venda: dataDoPortal(achado(texto, /Data Venda:\s*(\d{2}\/\d{2}\/\d{4})/)),
    data_vencimento: dataDoPortal(achado(texto, /Assembleia Atual:[^\n]*?Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/)),
    data_encerramento: dataDoPortal(achado(texto, /Data prevista para o encerramento:\s*(\d{2}\/\d{2}\/\d{4})/)),
    data_contemplacao: contemplacao,
    tipo_contemplacao: contemplacao && tipo ? (/^lance/i.test(tipo) ? 'lance' : 'sorteio') : null,
    parcelas_pagas: inteiroDe(/Resumo Parcelas Pagas[^\n]*\n\s*Qtde Total:\s*(\d+)/),
    parcelas_a_pagar: inteiroDe(/Resumo Parcelas a Pagar\s*Qtde Total:\s*([\d.,]+)/),
    parcelas_atraso: inteiroDe(/Qtde Total Atraso:\s*(\d+)/),
    // Primeiro "TOTAL R$" depois do título: os "a pagar" vêm abaixo ou à direita.
    valor_pago_adm: pagoAdministradora(texto),
    lance: contemplacao ? lancePendente(texto) : null
  };
}

// posicao é o que o servidor leu na "Posição do Consorciado"; é null quando o
// PDF foi escolhido à mão.
function situacaoNoNewkey(dados, posicao) {
  if (dados.data_contemplacao) return dados.lance ? 'lance_a_pagar' : 'contemplada';
  return posicao && posicao.desclassificacao ? 'desclassificada' : 'nao_contemplada';
}

function titularDoNome(nome, titulares) {
  const alvo = normalizarNomeDoPortal(nome);
  return titulares.find((t) => t.ativo && t.nomes_portal.some((n) => normalizarNomeDoPortal(n) === alvo)) || null;
}

function registroDoNewkey(dados, posicao, agoraIso, cotaAtual) {
  let situacao = situacaoNoNewkey(dados, posicao);
  if (!posicao && situacao === 'nao_contemplada' && cotaAtual && cotaAtual.portal_situacao === 'desclassificada') {
    situacao = 'desclassificada';
  }
  const lidos = ['bem', 'valor_bem', 'data_venda', 'data_vencimento', 'data_encerramento', 'valor_pago_adm',
    'parcelas_pagas', 'parcelas_a_pagar'];
  const registro = Object.fromEntries(lidos.filter((c) => dados[c] !== null).map((c) => [c, dados[c]]));
  const atraso = posicao && posicao.atraso !== null ? posicao.atraso : dados.parcelas_atraso;
  if (atraso !== null) registro.parcelas_atraso = atraso;
  const entrega = posicao ? dataDoPortal(posicao.entrega) : null;
  if (entrega) registro.portal_entrega = entrega;
  const lance = situacao === 'lance_a_pagar' ? dados.lance : null;
  return {
    ...registro,
    portal_situacao: situacao,
    portal_data: dados.data_contemplacao,
    portal_tipo: dados.tipo_contemplacao,
    portal_lance_valor: lance ? lance.valor : null,
    portal_lance_vencimento: lance ? lance.vencimento : null,
    portal_consultado_em: agoraIso,
    ultima_sincronizacao: agoraIso,
    ausente_na_ultima: false
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { dataDoPortal, lerDadosDoExtrato, situacaoNoNewkey, titularDoNome, registroDoNewkey };
}
