const {
  normalizarNome, recalcularArea, lerPlanilha, selecionarCotas,
  situacaoDaCota, montarPendencias, calcularResumo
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
    expect(situacaoDaCota(cota({ data_contemplacao: '2026-01-01' }))).toBe('a_publicar');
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
      cota({ id: 4, data_contemplacao: '2026-04-23' }),
      cota({ id: 3, data_contemplacao: '2026-11-30' }),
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
        cota({ id: 1, valor_bem: 1000, data_contemplacao: '2026-01-01', parcelas_atraso: 1 }),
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
