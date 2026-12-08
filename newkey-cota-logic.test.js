const fs = require('fs');
const path = require('path');
const { lerDadosDoExtrato, situacaoNoNewkey, titularDoNome, registroDoNewkey } = require('./newkey-cota-logic.js');

const ler = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const d0661 = lerDadosDoExtrato(ler('extrato-0661.txt'));
const d0091 = lerDadosDoExtrato(ler('extrato-0091.txt'));
const AGORA = '2026-12-08T15:00:00.000Z';
const posicao = (extra) => ({ atraso: 0, contemplacao: '', desclassificacao: '', entrega: '', ...extra });
const semContemplacao = { ...d0661, data_contemplacao: null, tipo_contemplacao: null, lance: null };

describe('lerDadosDoExtrato', () => {
  it('lê a identificação e os dados da cota', () => {
    expect(d0661).toMatchObject({
      grupo: '009554', cota: '661', versao: '00', nome: 'MOTO E TRILHA COMERCIO DE VEICULOS ME LTDA',
      contrato: '102043112', produto: 4, bem: '1116TX 50% - MOBI TREKKING 1.0 FLEX 5P.', valor_bem: 40315,
      data_venda: '2026-05-21', data_vencimento: '2026-08-20', data_encerramento: '2029-02-26',
      data_contemplacao: '2026-07-23', tipo_contemplacao: 'lance', parcelas_pagas: 9, parcelas_a_pagar: 25,
      parcelas_atraso: 0, valor_pago_adm: 24265.76
    });
    expect(d0661.lance).toBeNull();
  });

  it('acha o boleto de lance pendente e o atraso', () => {
    expect(d0091.lance).toEqual({ valor: 4797.45, vencimento: '2026-08-18' });
    expect(d0091.parcelas_atraso).toBe(1);
    expect(d0091.produto).toBe(1);
  });

  it('recusa um PDF que não é extrato', () => {
    expect(lerDadosDoExtrato('Boleto qualquer')).toBeNull();
  });
});

describe('situacaoNoNewkey', () => {
  it('lance pendente vira lance a pagar', () => {
    expect(situacaoNoNewkey(d0091, posicao())).toBe('lance_a_pagar');
  });
  it('contemplada sem boleto de lance', () => {
    expect(situacaoNoNewkey(d0661, posicao())).toBe('contemplada');
  });
  it('sem contemplação, com data de desclassificação', () => {
    expect(situacaoNoNewkey(semContemplacao, posicao({ desclassificacao: '30/10/2026' }))).toBe('desclassificada');
    expect(situacaoNoNewkey(semContemplacao, posicao())).toBe('nao_contemplada');
  });
});

describe('titularDoNome', () => {
  const titulares = [{ id: 1, nome: 'Carla', nomes_portal: ['Carla Dias dos Santos Valente'], ativo: true },
    { id: 2, nome: 'Antigo', nomes_portal: ['FULANO'], ativo: false }];
  it('casa pelo nome completo do portal, sem acento nem caixa', () => {
    expect(titularDoNome('CARLA DIAS DOS SANTOS VALENTE', titulares).id).toBe(1);
  });
  it('não casa nome desconhecido, parcial ou titular desativado', () => {
    expect(titularDoNome('CARLA DIAS', titulares)).toBeNull();
    expect(titularDoNome('FULANO', titulares)).toBeNull();
  });
});

describe('registroDoNewkey', () => {
  it('monta o que gravar na cota', () => {
    const r = registroDoNewkey(d0091, posicao({ atraso: 2 }), AGORA, null);
    expect(r).toMatchObject({
      parcelas_atraso: 2, parcelas_pagas: 6, parcelas_a_pagar: 29, ultima_sincronizacao: AGORA,
      portal_situacao: 'lance_a_pagar', portal_data: '2026-08-12', portal_tipo: 'lance',
      portal_lance_valor: 4797.45, portal_lance_vencimento: '2026-08-18', portal_consultado_em: AGORA,
      ausente_na_ultima: false
    });
    expect(r).not.toHaveProperty('portal_entrega');
    expect(r).not.toHaveProperty('contrato');
  });

  it('limpa o lance quando não há mais boleto e grava a entrega', () => {
    const r = registroDoNewkey(d0661, posicao({ entrega: '02/12/2026' }), AGORA, null);
    expect(r.portal_lance_valor).toBeNull();
    expect(r.portal_entrega).toBe('2026-12-02');
  });

  it('sem a Posição (PDF escolhido à mão) usa o atraso do extrato e não desfaz desclassificação', () => {
    const r = registroDoNewkey(semContemplacao, null, AGORA, { portal_situacao: 'desclassificada' });
    expect(r.parcelas_atraso).toBe(0);
    expect(r.portal_situacao).toBe('desclassificada');
  });

  it('não apaga com vazio o que não conseguiu ler', () => {
    const r = registroDoNewkey({ ...d0661, bem: null, valor_bem: null }, null, AGORA, null);
    expect(r).not.toHaveProperty('bem');
    expect(r).not.toHaveProperty('valor_bem');
  });
});
