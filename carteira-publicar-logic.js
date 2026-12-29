// Regras do botão Publicar da carteira. Funções puras, sem DOM nem banco.

const soNumero = (texto) => Number(String(texto ?? '').split('-')[0].replace(/\D/g, '')) || 0;
const mesmaCota = (a, b) => soNumero(a.grupo) > 0 && soNumero(a.cota) > 0
  && soNumero(a.grupo) === soNumero(b.grupo) && soNumero(a.cota) === soNumero(b.cota);

// Código de produto do extrato: 1 = motocicletas, 4 = automóveis.
function tipoSugerido(produto) {
  if (produto === 1) return 'moto';
  return produto === 4 ? 'carro' : '';
}

function conferirExtrato(cota, extrato) {
  if (!extrato.contemplada) return 'Pelo extrato, esta cota ainda não foi contemplada.';
  if (!mesmaCota(cota, extrato)) {
    return `Este extrato é de outra cota (${extrato.grupo}/${extrato.cota}), não da ${cota.grupo}/${cota.cota}.`;
  }
  return '';
}

function avisosDaPublicacao(cota, extrato, posicao, dados) {
  const atraso = posicao?.atraso ?? dados?.parcelas_atraso ?? cota.parcelas_atraso ?? 0;
  const avisos = [];
  if (atraso > 0) avisos.push(`⚠️ Há ${atraso} parcela(s) em atraso nesta cota.`);
  if (extrato.avisoLance) avisos.push(extrato.avisoLance);
  return avisos;
}

function anuncioExistente(cartas, cota, idsLigados) {
  return cartas.find((c) => !c.vendida_em && !idsLigados.has(c.id) && mesmaCota(c, cota)) || null;
}

// Anúncio aberto criado fora da carteira (Importar PDF, cadastro manual) é
// ligado à cota de mesmo grupo e cota, se não houver dúvida de qual é.
function ligacoesAutomaticas(cotas, cartas) {
  const ligadas = new Set(cotas.map((c) => c.carta_propria_id).filter(Boolean));
  const livres = cartas.filter((c) => !c.vendida_em && !ligadas.has(c.id)
    && String(c.administradora || '').trim().toUpperCase() === 'YAMAHA');
  const confirmadas = cotas.filter((c) => c.vinculo === 'confirmada' && !c.transferida_em);
  return confirmadas.filter((c) => !c.carta_propria_id).flatMap((cota) => {
    const carta = livres.find((c) => mesmaCota(c, cota));
    const unica = confirmadas.filter((c) => mesmaCota(c, cota)).length === 1;
    return carta && unica ? [{ cotaId: cota.id, cartaId: carta.id }] : [];
  });
}

function montarAnuncio(campos) {
  const numero = (v) => String(v ?? '').trim() === '' ? NaN : Number(v);
  if (!['moto', 'carro'].includes(campos.tipo)) return { erro: 'Escolha moto ou carro.' };
  const valores = {
    credito: numero(campos.credito), custo: numero(campos.custo), agio: numero(campos.agio),
    prazo: numero(campos.prazo), parcela: numero(campos.parcela)
  };
  const nomes = { credito: 'o crédito', custo: 'o custo', agio: 'o ágio', prazo: 'o prazo', parcela: 'a parcela' };
  const falta = Object.keys(valores).find((k) => !Number.isFinite(valores[k]) || valores[k] < 0
    || (k !== 'agio' && valores[k] === 0));
  if (falta) return { erro: `Confira ${nomes[falta]}.` };
  if (!campos.vencimento) return { erro: 'Informe o vencimento.' };
  return {
    registro: {
      administradora: campos.administradora, grupo: campos.grupo, cota: campos.cota, tipo: campos.tipo,
      ...valores, entrada: Math.round((valores.custo + valores.agio) * 100) / 100, vencimento: campos.vencimento
    }
  };
}

// Valores novos para um anúncio já publicado, a partir do extrato. O ágio é
// sempre o do anúncio.
function sugerirAtualizacao(carta, extrato) {
  const [dia, mes, ano] = String(extrato.vencimento || '').split('/');
  const sugestao = {
    credito: extrato.credito, prazo: extrato.prazo, parcela: extrato.parcela,
    vencimento: ano ? `${ano}-${mes}-${dia}` : null, custo: null, agio: null, aviso: ''
  };
  if (carta.custo === null || carta.custo === undefined || carta.agio === null || carta.agio === undefined) {
    return sugestao;
  }
  const pago = extrato.custoDaCarta;
  sugestao.agio = Number(carta.agio);
  sugestao.custo = Number(carta.custo);
  if (pago === null || pago === undefined) return sugestao;
  // Diferença de até 3 parcelas é o que se pagou desde o anúncio. Mais que isso
  // costuma ser carta comprada de outro dono, com custo próprio.
  if (Math.abs(pago - sugestao.custo) <= 3 * (extrato.parcela || 0)) {
    sugestao.custo = Math.round(pago * 100) / 100;
  } else {
    sugestao.aviso = `⚠️ O pago à administradora no extrato é R$ ${pago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}, `
      + 'bem diferente do custo do anúncio. Mantive o custo do anúncio: confira.';
  }
  return sugestao;
}

// Só os valores que mudam com o tempo: reserva, tipo e grupo/cota ficam como estão.
function montarAtualizacao(campos) {
  const vazio = (v) => String(v ?? '').trim() === '';
  const nomes = { credito: 'o crédito', prazo: 'o prazo', parcela: 'a parcela' };
  const registro = {};
  for (const [campo, nome] of Object.entries(nomes)) {
    const valor = Number(campos[campo]);
    if (vazio(campos[campo]) || !Number.isFinite(valor) || valor <= 0) return { erro: `Confira ${nome}.` };
    registro[campo] = valor;
  }
  if (!campos.vencimento) return { erro: 'Informe o vencimento.' };
  registro.vencimento = campos.vencimento;
  if (vazio(campos.custo) && vazio(campos.agio)) return { registro };
  if (vazio(campos.custo) || vazio(campos.agio)) return { erro: 'Preencha custo e ágio juntos, ou deixe os dois vazios.' };
  const custo = Number(campos.custo);
  const agio = Number(campos.agio);
  if (!(custo > 0)) return { erro: 'Confira o custo.' };
  if (!(agio >= 0)) return { erro: 'Confira o ágio.' };
  return { registro: { ...registro, custo, agio, entrada: Math.round((custo + agio) * 100) / 100 } };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    tipoSugerido, conferirExtrato, avisosDaPublicacao, anuncioExistente, montarAnuncio, sugerirAtualizacao,
    montarAtualizacao, ligacoesAutomaticas
  };
}
