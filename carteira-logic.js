// Regras da Carteira Própria: leitura da planilha "Gestão de Carteira" do
// portal Yamaha, situação de cada cota, pendências e indicadores. Funções
// puras, sem DOM nem banco.

const COLUNAS_PLANILHA = ['CONTRATO', 'GRUPO', 'COTA', 'VERSAO', 'DATA CANCELAMENTO', 'NOME CONSORCIADO',
  'CONTEMPLACAO', 'ENTREGA', 'PARCELAS EM ATRASO', 'PARCELAS A PAGAR'];

const DIAS_VENCENDO = 7;
const DIAS_CONTEMPLACAO_NOVA = 30;
const DIAS_DESATUALIZADA = 2;

function normalizarNome(nome) {
  return String(nome ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
}

// A exportação do portal declara a área usada como "A1" mesmo tendo milhares
// de linhas; sem recalcular, o leitor de xlsx devolve uma planilha vazia.
function recalcularArea(ws) {
  let maxColuna = 0;
  let maxLinha = 0;
  for (const chave of Object.keys(ws)) {
    const m = /^([A-Z]+)(\d+)$/.exec(chave);
    if (!m) continue;
    const coluna = [...m[1]].reduce((n, letra) => n * 26 + letra.charCodeAt(0) - 64, 0);
    maxColuna = Math.max(maxColuna, coluna);
    maxLinha = Math.max(maxLinha, Number(m[2]));
  }
  if (!maxColuna) return ws;
  let letras = '';
  for (let n = maxColuna; n > 0; n = Math.floor((n - 1) / 26)) {
    letras = String.fromCharCode(65 + ((n - 1) % 26)) + letras;
  }
  ws['!ref'] = `A1:${letras}${maxLinha}`;
  return ws;
}

function textoCelula(valor) {
  return String(valor ?? '').trim();
}

function dataIso(valor) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(textoCelula(valor));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// A planilha usa ponto decimal ("43460.00").
function numero(valor) {
  const t = textoCelula(valor);
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function inteiro(valor) {
  const n = numero(valor);
  return n === null ? null : Math.trunc(n);
}

function lerPlanilha(linhas) {
  const cabecalho = (linhas[0] || []).map(normalizarNome);
  const faltam = COLUNAS_PLANILHA.filter((c) => !cabecalho.includes(c));
  if (faltam.length) {
    throw new Error(`Coluna(s) ausente(s) na planilha: ${faltam.join(', ')}. Envie a Gestão de Carteira do portal.`);
  }
  const indice = new Map(cabecalho.map((nome, i) => [nome, i]));

  const itens = [];
  for (const linha of linhas.slice(1)) {
    const get = (coluna) => textoCelula(linha[indice.get(coluna)]);
    const contrato = get('CONTRATO');
    const grupo = get('GRUPO');
    const cota = get('COTA');
    if (!contrato || !grupo || !cota) continue;
    const versao = get('VERSAO');
    const dataCancelamento = dataIso(get('DATA CANCELAMENTO'));
    itens.push({
      contrato,
      grupo: grupo.padStart(6, '0'),
      cota: String(Number(cota) || cota),
      nome: get('NOME CONSORCIADO'),
      ativa: !dataCancelamento && (versao === '' || Number(versao) === 0),
      bem: get('BEM') || null,
      valor_bem: numero(get('VLR. BEM')),
      data_venda: dataIso(get('DATA VENDA')),
      data_vencimento: dataIso(get('DATA VENCIMENTO')),
      data_cancelamento: dataCancelamento,
      data_contemplacao: dataIso(get('CONTEMPLACAO')),
      tipo_contemplacao: get('TIPO CONTEMPLACAO') || null,
      data_entrega: dataIso(get('ENTREGA')),
      data_encerramento: dataIso(get('DATA ENCERRAMENTO')),
      valor_pago_adm: numero(get('VALOR PAGO')),
      percentual_a_pagar: numero(get('% A PAGAR')),
      parcelas_pagas: inteiro(get('PARCELAS PAGAS')),
      parcelas_a_pagar: inteiro(get('PARCELAS A PAGAR')),
      parcelas_atraso: inteiro(get('PARCELAS EM ATRASO')) ?? 0
    });
  }
  return itens;
}

// Só sai daqui o que é de titular ativo, e sem o nome: o restante da planilha
// (carteira de clientes) não é enviado ao banco.
function selecionarCotas(itens, titulares) {
  const titularPorNome = new Map();
  for (const t of titulares) {
    if (!t.ativo) continue;
    for (const nome of t.nomes_portal) titularPorNome.set(normalizarNome(nome), t.id);
  }
  const porContrato = new Map();
  for (const { nome, ...item } of itens) {
    const titularId = titularPorNome.get(normalizarNome(nome));
    if (titularId === undefined) continue;
    const anterior = porContrato.get(item.contrato);
    if (anterior && anterior.ativa && !item.ativa) continue;
    porContrato.set(item.contrato, { ...item, titular_id: titularId });
  }
  return [...porContrato.values()];
}

// O que vale sobre a contemplação é o que foi confirmado no Newkey: a data da
// planilha é só a última contemplação, mesmo que o lance não tenha sido pago.
// Uma data da planilha posterior à consulta pede nova conferência.
function contemplacaoDaCota(cota) {
  const consulta = String(cota.portal_consultado_em || '').slice(0, 10);
  if (cota.portal_situacao && !(cota.data_contemplacao && cota.data_contemplacao > consulta)) {
    return cota.portal_situacao;
  }
  return cota.data_contemplacao ? 'conferir' : 'nao_contemplada';
}

function registroDaConfirmacao(cota, escolha, agoraIso) {
  const { situacao, lanceValor, lanceVencimento } = escolha;
  if (!situacao) return {};
  const temContemplacao = situacao === 'contemplada' || situacao === 'lance_a_pagar';
  const registro = {
    portal_situacao: situacao,
    portal_data: null,
    portal_lance_valor: situacao === 'lance_a_pagar' ? Number(lanceValor) || null : null,
    portal_lance_vencimento: situacao === 'lance_a_pagar' ? lanceVencimento || null : null,
    portal_consultado_em: agoraIso
  };
  // Uma contemplação mais nova na planilha substitui a data e o tipo antigos.
  const nova = Boolean(cota.data_contemplacao && cota.portal_data && cota.data_contemplacao > cota.portal_data);
  if (temContemplacao) {
    registro.portal_data = (nova ? cota.data_contemplacao : cota.portal_data || cota.data_contemplacao) || null;
    if (nova) registro.portal_tipo = null;
  } else {
    registro.portal_tipo = null;
    registro.portal_entrega = null;
  }
  return registro;
}

function situacaoDaCota(cota, carta) {
  if (cota.vinculo !== 'confirmada') return cota.vinculo;
  if (carta && carta.vendida_em) return 'vendida';
  if (cota.transferida_em) return 'transferida';
  if (cota.carta_propria_id) return 'a_venda';
  if (cota.data_cancelamento) return 'cancelada';
  if (cota.data_entrega || cota.portal_entrega) return 'entregue';
  const contemplacao = contemplacaoDaCota(cota);
  if (contemplacao === 'contemplada') return 'a_publicar';
  if (contemplacao === 'lance_a_pagar' || contemplacao === 'conferir') return contemplacao;
  return 'a_contemplar';
}

// Com o lance ainda por pagar também se anuncia: os valores saem ajustados do
// extrato, como no "Importar PDF".
const podePublicar = (situacao) => situacao === 'a_publicar' || situacao === 'lance_a_pagar';

function diasEntre(deIso, ateIso) {
  return Math.round((Date.parse(ateIso.slice(0, 10)) - Date.parse(deIso.slice(0, 10))) / 86400000);
}

function formatarDataBr(iso) {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

const PRIORIDADE = {
  lance: 0, conferir: 3, atraso: 1, vencendo: 2, contemplacao_nova: 3, anuncio: 4, a_publicar: 4,
  transferida: 3, ausente: 5, desatualizada: 6, a_confirmar: 7
};

function montarPendencias(cotas, cartas, hojeIso) {
  const pendencias = [];
  const incluir = (tipo, cota, data, texto) =>
    pendencias.push({ tipo, prioridade: PRIORIDADE[tipo], cotaId: cota ? cota.id : null, data, texto });
  let aConfirmar = 0;
  let desatualizadas = 0;

  for (const cota of cotas) {
    const situacao = situacaoDaCota(cota, cartas.get(cota.carta_propria_id));
    if (situacao === 'a_confirmar') { aConfirmar += 1; continue; }
    if (['excluida', 'cancelada'].includes(situacao)) continue;

    if (situacao === 'transferida') {
      incluir('transferida', cota, null, 'No Newkey a cota está em outro nome: confira se foi transferida');
      continue;
    }

    // Lance em aberto derruba a contemplação: avisa até em cota já vendida.
    if (!cota.transferida_em && contemplacaoDaCota(cota) === 'lance_a_pagar') {
      const valor = cota.portal_lance_valor
        ? ` de R$ ${Number(cota.portal_lance_valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '';
      const vence = cota.portal_lance_vencimento;
      const prazo = !vence ? ' em aberto'
        : diasEntre(hojeIso, vence) < 0 ? ` venceu em ${formatarDataBr(vence)}: confira no Newkey`
          : ` vence em ${formatarDataBr(vence)}`;
      incluir('lance', cota, vence || null, `Boleto do lance${valor}${prazo}`);
    }
    if (situacao === 'vendida') {
      // portal_assembleia só é preenchida pela atualização automática, que só
      // grava quando a cota ainda está no nome de um titular.
      if (cota.portal_assembleia && !cota.transferida_em && cota.parcelas_atraso > 0) {
        incluir('atraso', cota, cota.data_vencimento,
          `Vendida ainda no seu nome com ${cota.parcelas_atraso} parcela(s) em atraso`);
      }
      continue;
    }
    const anunciado = situacao === 'a_venda' ? cartas.get(cota.carta_propria_id)?.vencimento : null;
    if (anunciado && anunciado < hojeIso) {
      incluir('anuncio', cota, anunciado,
        `Anúncio com vencimento de ${formatarDataBr(anunciado)} já passado: use Atualizar anúncio`);
    }
    if (situacao === 'conferir') {
      incluir('conferir', cota, cota.data_contemplacao,
        `Planilha mostra contemplação em ${formatarDataBr(cota.data_contemplacao)}: confirme no Newkey`);
    }

    if (cota.parcelas_atraso > 0) {
      incluir('atraso', cota, cota.data_vencimento,
        `${cota.parcelas_atraso} parcela(s) em atraso`);
    }
    if (cota.data_vencimento && cota.parcelas_a_pagar > 0) {
      const faltam = diasEntre(hojeIso, cota.data_vencimento);
      if (faltam >= 0 && faltam <= DIAS_VENCENDO) {
        incluir('vencendo', cota, cota.data_vencimento, `Parcela vence em ${formatarDataBr(cota.data_vencimento)}`);
      }
    }
    if (situacao === 'a_publicar') {
      const dataContemplacao = cota.portal_data || cota.data_contemplacao;
      const recente = Boolean(dataContemplacao) && diasEntre(dataContemplacao, hojeIso) <= DIAS_CONTEMPLACAO_NOVA;
      const quando = dataContemplacao ? ` em ${formatarDataBr(dataContemplacao)}` : '';
      incluir(recente ? 'contemplacao_nova' : 'a_publicar', cota, dataContemplacao,
        recente ? `Nova contemplação${quando}, aguardando importação para venda`
          : `Contemplada${quando}, aguardando importação para venda`);
    }
    if (cota.ausente_na_ultima) {
      incluir('ausente', cota, null, 'Não veio na última planilha importada: confira no portal');
    }
    if (cota.parcelas_a_pagar === 0) continue;
    if (!cota.ultima_sincronizacao || diasEntre(cota.ultima_sincronizacao, hojeIso) > DIAS_DESATUALIZADA) {
      desatualizadas += 1;
    }
  }

  if (desatualizadas) {
    incluir('desatualizada', null, null,
      `${desatualizadas} cota(s) com dados de mais de ${DIAS_DESATUALIZADA} dias: use Atualizar agora ou importe a planilha`);
  }
  if (aConfirmar) {
    incluir('a_confirmar', null, null, `${aConfirmar} cota(s) aguardando você confirmar ou excluir`);
  }
  return pendencias.sort((a, b) =>
    a.prioridade - b.prioridade || String(a.data || '').localeCompare(String(b.data || '')));
}

function calcularResumo(cotas, cartas, lancamentos) {
  const resumo = {
    confirmadas: 0, credito: 0, investido: 0, emAtraso: 0, contempladas: 0,
    aPublicar: 0, aVenda: 0, vendidas: 0, aConfirmar: 0
  };
  const emCarteira = new Set();
  for (const cota of cotas) {
    const situacao = situacaoDaCota(cota, cartas.get(cota.carta_propria_id));
    if (situacao === 'a_confirmar') resumo.aConfirmar += 1;
    if (situacao === 'vendida') resumo.vendidas += 1;
    if (['a_confirmar', 'excluida', 'vendida', 'cancelada', 'transferida'].includes(situacao)) continue;
    emCarteira.add(cota.id);
    resumo.confirmadas += 1;
    resumo.credito += Number(cota.valor_bem) || 0;
    if (cota.parcelas_atraso > 0) resumo.emAtraso += 1;
    if (situacao === 'entregue' || contemplacaoDaCota(cota) === 'contemplada') resumo.contempladas += 1;
    if (situacao === 'a_publicar') resumo.aPublicar += 1;
    if (situacao === 'a_venda') resumo.aVenda += 1;
  }
  for (const l of lancamentos) {
    if (l.tipo !== 'venda' && emCarteira.has(l.cota_id)) resumo.investido += Number(l.valor) || 0;
  }
  return resumo;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    podePublicar,
    normalizarNome, recalcularArea, lerPlanilha, selecionarCotas,
    situacaoDaCota, montarPendencias, calcularResumo, formatarDataBr,
    contemplacaoDaCota, registroDaConfirmacao
  };
}
