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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { tipoSugerido, conferirExtrato, avisosDaPublicacao, anuncioExistente, montarAnuncio };
}
