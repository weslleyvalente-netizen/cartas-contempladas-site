const {
  normalizarNome, recalcularArea, lerPlanilha, selecionarCotas,
  situacaoDaCota, montarPendencias, calcularResumo, contemplacaoDaCota, registroDaConfirmacao
} = require('./carteira-logic.js');

const CABECALHO = ['Contrato', 'Grupo', 'Cota', 'Versão', 'Data Venda', 'Data Vencimento', 'CPF Vendedor',
  'Data Cancelamento', 'Bem', 'Vlr. Bem', 'Contemplação', 'Tipo Contemplação', 'Entrega', 'Fornecedor',
  'Valor Pago', '% A Pagar', 'Vlr. a Pagar', 'Parcelas Pagas', 'Parcelas A Pagar', 'Parcelas em Atraso',
  'Data Encerramento', 'Cota Transf.', 'Nome Consorciado', 'DDD', 'Fone', 'Email'];

function linha(campos) {
  const base = {
    'Contrato': '20170001', 'Grupo': '008034', 'Cota': '0114', 'Versão': '0', 'Data Venda': '14/12/2020',
    'Data Vencimento': '23/11/2026', 'Bem': 'HB20', 'Vlr. Bem': '43460.00', 'Valor Pago': '47331.52',
    '% A Pagar': '1.4916', 'Vlr. a Pagar': '0', 'Parcelas Pagas': '71', 'Parcelas A Pagar': '1',
    'Parcelas em Atraso': '1', 'Nome Consorciado': 'FULANO DE TAL'
  };
  const dados = { ...base, ...campos };
  return CABECALHO.map((c) => dados[c] ?? '');
}

const titulares = [
  { id: 1, nomes_portal: ['Fulano de Tal'], ativo: true },
  { id: 2, nomes_portal: ['EMPRESA EXEMPLO ME LTDA'], ativo: false }
];

function cota(campos) {
  return {
    id: 1, vinculo: 'confirmada', grupo: '008034', cota: '114', valor_bem: 1000, parcelas_atraso: 0,
    parcelas_a_pagar: 10, data_vencimento: null, data_contemplacao: null, data_entrega: null,
    data_cancelamento: null, carta_propria_id: null, ausente_na_ultima: false,
    ultima_sincronizacao: '2026-12-07T10:00:00Z', ...campos
  };
}

describe('normalizarNome', () => {
  it('ignora acento, caixa e espaço sobrando', () => {
    expect(normalizarNome('  José   da Silva ')).toBe('JOSE DA SILVA');
  });
});

describe('recalcularArea', () => {
  it('corrige a área declarada como A1', () => {
    const ws = { '!ref': 'A1', A1: { v: 'x' }, Z3: { v: 'y' }, B2: { v: 'z' } };
    expect(recalcularArea(ws)['!ref']).toBe('A1:Z3');
  });
});

describe('lerPlanilha', () => {
  it('converte datas, números e ignora o saldo da planilha', () => {
    const [item] = lerPlanilha([CABECALHO, linha({ 'Contemplação': '23/04/2026', 'Tipo Contemplação': 'SO' })]);
    expect(item).toMatchObject({
      contrato: '20170001', grupo: '008034', cota: '114', ativa: true, valor_bem: 43460,
      valor_pago_adm: 47331.52, parcelas_atraso: 1, data_contemplacao: '2026-04-23',
      data_vencimento: '2026-11-23', data_entrega: null
    });
    expect(item).not.toHaveProperty('saldo');
  });

  it('marca cancelada ou versão diferente de zero como inativa', () => {
    const itens = lerPlanilha([CABECALHO, linha({ 'Data Cancelamento': '01/02/2025' }), linha({ 'Versão': '1' })]);
    expect(itens.map((i) => i.ativa)).toEqual([false, false]);
  });

  it('ignora linhas vazias', () => {
    expect(lerPlanilha([CABECALHO, CABECALHO.map(() => '')])).toEqual([]);
  });

  it('recusa arquivo sem as colunas da Gestão de Carteira', () => {
    expect(() => lerPlanilha([['Nome', 'Valor'], ['a', 1]])).toThrow(/Coluna/);
  });
});

describe('selecionarCotas', () => {
  it('casa o nome completo, nunca só o primeiro nome', () => {
    const itens = lerPlanilha([CABECALHO, linha({}), linha({ 'Contrato': '9', 'Nome Consorciado': 'FULANO PEREIRA' })]);
    const r = selecionarCotas(itens, titulares);
    expect(r.map((i) => i.contrato)).toEqual(['20170001']);
    expect(r[0].titular_id).toBe(1);
  });

  it('não leva nome nem dados de clientes para o resultado', () => {
    const r = selecionarCotas(lerPlanilha([CABECALHO, linha({})]), titulares);
    expect(r[0]).not.toHaveProperty('nome');
  });

  it('ignora titular desativado', () => {
    const itens = lerPlanilha([CABECALHO, linha({ 'Nome Consorciado': 'EMPRESA EXEMPLO ME LTDA' })]);
    expect(selecionarCotas(itens, titulares)).toEqual([]);
  });

  it('com o mesmo contrato repetido, prevalece a linha ativa', () => {
    const itens = lerPlanilha([CABECALHO, linha({ 'Versão': '1', 'Bem': 'ANTIGO' }), linha({ 'Bem': 'ATUAL' })]);
    const r = selecionarCotas(itens, titulares);
    expect(r).toHaveLength(1);
    expect(r[0].bem).toBe('ATUAL');
  });
});

describe('situacaoDaCota', () => {
  it('segue a ordem vendida > à venda > cancelada > entregue > a publicar > a contemplar', () => {
    expect(situacaoDaCota(cota({ carta_propria_id: 5 }), { vendida_em: '2026-12-01' })).toBe('vendida');
    expect(situacaoDaCota(cota({ carta_propria_id: 5 }), { vendida_em: null })).toBe('a_venda');
    expect(situacaoDaCota(cota({ data_cancelamento: '2026-01-01' }))).toBe('cancelada');
    expect(situacaoDaCota(cota({ data_contemplacao: '2026-01-01', data_entrega: '2026-02-01' }))).toBe('entregue');
    expect(situacaoDaCota(cota({ portal_situacao: 'contemplada', portal_consultado_em: '2026-12-07T15:00:00Z' }))).toBe('a_publicar');
    expect(situacaoDaCota(cota({}))).toBe('a_contemplar');
  });

  it('vínculo vem antes de qualquer outra situação', () => {
    expect(situacaoDaCota(cota({ vinculo: 'a_confirmar', data_contemplacao: '2026-01-01' }))).toBe('a_confirmar');
    expect(situacaoDaCota(cota({ vinculo: 'excluida' }))).toBe('excluida');
  });
});

describe('montarPendencias', () => {
  const hoje = '2026-12-07';

  it('ordena atraso, vencimento, contemplação nova e publicação', () => {
    const p = montarPendencias([
      cota({ id: 4, data_contemplacao: '2026-04-23', portal_situacao: 'contemplada', portal_consultado_em: '2026-12-07T15:00:00Z' }),
      cota({ id: 3, data_contemplacao: '2026-11-30', portal_situacao: 'contemplada', portal_consultado_em: '2026-12-07T15:00:00Z' }),
      cota({ id: 2, data_vencimento: '2026-12-10' }),
      cota({ id: 1, parcelas_atraso: 2 })
    ], new Map(), hoje);
    expect(p.map((x) => [x.tipo, x.cotaId])).toEqual([
      ['atraso', 1], ['vencendo', 2], ['contemplacao_nova', 3], ['a_publicar', 4]
    ]);
  });

  it('vencimento passado ou distante não é "vencendo"', () => {
    const p = montarPendencias([
      cota({ id: 1, data_vencimento: '2026-12-01' }),
      cota({ id: 2, data_vencimento: '2026-12-30' })
    ], new Map(), hoje);
    expect(p).toEqual([]);
  });

  it('não cobra cota vendida, excluída ou cancelada', () => {
    const p = montarPendencias([
      cota({ id: 1, parcelas_atraso: 1, carta_propria_id: 5 }),
      cota({ id: 2, parcelas_atraso: 1, vinculo: 'excluida' }),
      cota({ id: 3, parcelas_atraso: 1, data_cancelamento: '2026-01-01' })
    ], new Map([[5, { vendida_em: '2026-12-01' }]]), hoje);
    expect(p).toEqual([]);
  });

  it('junta as cotas a confirmar e as desatualizadas em uma linha cada', () => {
    const p = montarPendencias([
      cota({ id: 1, vinculo: 'a_confirmar' }),
      cota({ id: 2, vinculo: 'a_confirmar' }),
      cota({ id: 3, ultima_sincronizacao: '2026-12-01T10:00:00Z' })
    ], new Map(), hoje);
    expect(p.map((x) => x.tipo)).toEqual(['desatualizada', 'a_confirmar']);
    expect(p[1].texto).toContain('2');
  });
});

describe('calcularResumo', () => {
  it('soma só o que está na carteira e não conta venda como investimento', () => {
    const r = calcularResumo(
      [
        cota({ id: 1, valor_bem: 1000, data_contemplacao: '2026-01-01', parcelas_atraso: 1, portal_situacao: 'contemplada', portal_consultado_em: '2026-12-07T15:00:00Z' }),
        cota({ id: 2, valor_bem: 2000, carta_propria_id: 5 }),
        cota({ id: 3, valor_bem: 4000, vinculo: 'a_confirmar' })
      ],
      new Map([[5, { vendida_em: '2026-12-01' }]]),
      [
        { cota_id: 1, tipo: 'aquisicao', valor: 300 },
        { cota_id: 1, tipo: 'parcela', valor: 100 },
        { cota_id: 1, tipo: 'venda', valor: 900 },
        { cota_id: 2, tipo: 'aquisicao', valor: 50 }
      ]
    );
    expect(r).toEqual({
      confirmadas: 1, credito: 1000, investido: 400, emAtraso: 1, contempladas: 1,
      aPublicar: 1, aVenda: 0, vendidas: 1, aConfirmar: 1
    });
  });
});

describe('contemplação confirmada no Newkey', () => {
  const consulta = { portal_consultado_em: '2026-12-07T15:00:00Z' };
  const hoje = '2026-12-07';

  it('data só da planilha fica para conferir, nunca a publicar', () => {
    const c = cota({ data_contemplacao: '2026-10-19' });
    expect(contemplacaoDaCota(c)).toBe('conferir');
    expect(situacaoDaCota(c)).toBe('conferir');
  });

  it('o Newkey vale mais que a planilha', () => {
    const c = cota({ data_contemplacao: '2026-10-19', portal_situacao: 'desclassificada', ...consulta });
    expect(contemplacaoDaCota(c)).toBe('desclassificada');
    expect(situacaoDaCota(c)).toBe('a_contemplar');
  });

  it('planilha com contemplação posterior à consulta pede nova conferência', () => {
    const c = cota({ data_contemplacao: '2026-12-28', portal_situacao: 'nao_contemplada', ...consulta });
    expect(contemplacaoDaCota(c)).toBe('conferir');
  });

  it('lance a pagar tem situação própria e entrega do portal conta como entregue', () => {
    expect(situacaoDaCota(cota({ portal_situacao: 'lance_a_pagar', ...consulta }))).toBe('lance_a_pagar');
    expect(situacaoDaCota(cota({ portal_situacao: 'contemplada', portal_entrega: '2026-05-04', ...consulta }))).toBe('entregue');
  });

  it('lance a pagar é a primeira pendência, com valor e vencimento', () => {
    const p = montarPendencias([
      cota({ id: 1, parcelas_atraso: 1 }),
      cota({ id: 2, portal_situacao: 'lance_a_pagar', portal_lance_valor: 6772.13, portal_lance_vencimento: '2026-12-09', ...consulta })
    ], new Map(), hoje);
    expect(p.map((x) => [x.tipo, x.cotaId])).toEqual([['lance', 2], ['atraso', 1]]);
    expect(p[0].texto).toContain('6.772,13');
    expect(p[0].texto).toContain('09/12/2026');
  });

  it('lance com boleto vencido avisa que venceu', () => {
    const p = montarPendencias([cota({ id: 1, portal_situacao: 'lance_a_pagar',
      portal_lance_vencimento: '2026-12-05', ...consulta })], new Map(), hoje);
    expect(p[0].texto).toContain('venceu em 05/12/2026');
  });

  it('contemplada sem confirmação vira pendência de conferência', () => {
    const p = montarPendencias([cota({ id: 1, data_contemplacao: '2026-10-19' })], new Map(), hoje);
    expect(p.map((x) => x.tipo)).toEqual(['conferir']);
  });

  it('usa a data do portal para a pendência de nova contemplação', () => {
    const p = montarPendencias([cota({ id: 1, portal_situacao: 'contemplada', portal_data: '2026-11-26', ...consulta })], new Map(), hoje);
    expect(p[0].tipo).toBe('contemplacao_nova');
    expect(p[0].texto).toContain('26/11/2026');
  });

  it('o resumo não conta desclassificada nem lance a pagar como contemplada', () => {
    const r = calcularResumo([
      cota({ id: 1, data_contemplacao: '2026-10-19', portal_situacao: 'desclassificada', ...consulta }),
      cota({ id: 2, portal_situacao: 'lance_a_pagar', ...consulta }),
      cota({ id: 3, portal_situacao: 'contemplada', ...consulta })
    ], new Map(), []);
    expect(r.contempladas).toBe(1);
    expect(r.aPublicar).toBe(1);
  });

  it('registrar "contemplada" limpa o boleto do lance e mantém a data', () => {
    const r = registroDaConfirmacao(
      cota({ portal_situacao: 'lance_a_pagar', portal_data: '2026-11-26', portal_lance_valor: 998.27, portal_lance_vencimento: '2026-12-09' }),
      { situacao: 'contemplada' }, '2026-12-09T12:00:00Z');
    expect(r).toEqual({ portal_situacao: 'contemplada', portal_data: '2026-11-26', portal_lance_valor: null,
      portal_lance_vencimento: null, portal_consultado_em: '2026-12-09T12:00:00Z' });
  });

  it('registrar "desclassificada" apaga data, tipo e boleto antigos', () => {
    const r = registroDaConfirmacao(cota({ portal_situacao: 'contemplada', portal_data: '2026-11-26' }),
      { situacao: 'desclassificada' }, '2026-12-10T12:00:00Z');
    expect(r).toMatchObject({ portal_data: null, portal_tipo: null, portal_entrega: null, portal_lance_valor: null });
  });

  it('registrar "lance a pagar" guarda valor e vencimento informados', () => {
    const r = registroDaConfirmacao(cota({ data_contemplacao: '2026-12-28' }),
      { situacao: 'lance_a_pagar', lanceValor: '500.5', lanceVencimento: '2027-01-08' }, '2026-12-29T12:00:00Z');
    expect(r).toMatchObject({ portal_data: '2026-12-28', portal_lance_valor: 500.5, portal_lance_vencimento: '2027-01-08' });
  });

  it('contemplada de novo usa a data mais recente e descarta o tipo antigo', () => {
    const r = registroDaConfirmacao(cota({ data_contemplacao: '2027-02-26', portal_data: '2026-11-26', portal_tipo: 'LL 38%' }),
      { situacao: 'contemplada' }, '2027-03-01T12:00:00Z');
    expect(r).toMatchObject({ portal_data: '2027-02-26', portal_tipo: null });
  });

  it('sem escolha não registra nada', () => {
    expect(registroDaConfirmacao(cota({}), { situacao: '' }, '2026-12-09T12:00:00Z')).toEqual({});
  });
});

describe('podePublicar', () => {
  const { podePublicar } = require('./carteira-logic.js');
  it('vale para contemplada, com o lance pago ou ainda a pagar', () => {
    expect(podePublicar('a_publicar')).toBe(true);
    expect(podePublicar('lance_a_pagar')).toBe(true);
  });
  it('não vale para as demais situações', () => {
    ['a_contemplar', 'conferir', 'a_venda', 'vendida', 'transferida', 'entregue', 'cancelada', 'a_confirmar', 'excluida']
      .forEach((s) => expect(podePublicar(s)).toBe(false));
  });
});
