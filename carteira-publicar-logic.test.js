const { tipoSugerido, conferirExtrato, avisosDaPublicacao, anuncioExistente, montarAnuncio } =
  require('./carteira-publicar-logic.js');

const cota = { id: 7, grupo: '009554', cota: '661', parcelas_atraso: 0 };
const extrato = { contemplada: true, grupo: '009554', cota: '0661-00', avisoLance: null };
const campos = {
  administradora: 'YAMAHA', grupo: '009554', cota: '0661-00', tipo: 'moto', credito: '21351', custo: '9185.01',
  agio: '3000', prazo: '29', parcela: '474.74', vencimento: '2026-12-20'
};

describe('tipoSugerido', () => {
  it('vem do produto do extrato', () => {
    expect(tipoSugerido(1)).toBe('moto');
    expect(tipoSugerido(4)).toBe('carro');
    expect(tipoSugerido(105)).toBe('');
  });
});

describe('conferirExtrato', () => {
  it('aceita o extrato da própria cota', () => {
    expect(conferirExtrato(cota, extrato)).toBe('');
  });
  it('recusa extrato de outra cota', () => {
    expect(conferirExtrato(cota, { ...extrato, cota: '0662-00' })).toContain('outra cota');
  });
  it('recusa cota não contemplada', () => {
    expect(conferirExtrato(cota, { contemplada: false })).toContain('contempla');
  });
});

describe('avisosDaPublicacao', () => {
  it('avisa atraso e lance', () => {
    const avisos = avisosDaPublicacao(cota, { ...extrato, avisoLance: 'Lance pendente' }, { atraso: 1 }, null);
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('1 parcela');
    expect(avisos[1]).toBe('Lance pendente');
  });
  it('sem a Posição usa o atraso do extrato', () => {
    expect(avisosDaPublicacao(cota, extrato, null, { parcelas_atraso: 2 })[0]).toContain('2 parcela');
  });
  it('nada a avisar', () => {
    expect(avisosDaPublicacao(cota, extrato, { atraso: 0 }, null)).toHaveLength(0);
  });
});

describe('anuncioExistente', () => {
  const cartas = [
    { id: 1, grupo: '9554', cota: '661', vendida_em: '2026-01-01' },
    { id: 2, grupo: '009554', cota: '0661-00', vendida_em: null },
    { id: 3, grupo: null, cota: null, vendida_em: null }
  ];
  it('acha o anúncio aberto do mesmo grupo e cota', () => {
    expect(anuncioExistente(cartas, cota, new Set()).id).toBe(2);
  });
  it('ignora o que já está ligado a outra cota', () => {
    expect(anuncioExistente(cartas, cota, new Set([2]))).toBeNull();
  });
});

describe('montarAnuncio', () => {
  it('entrada = custo + ágio, sem sobra de centavos', () => {
    const { registro } = montarAnuncio(campos);
    expect(registro).toEqual({
      administradora: 'YAMAHA', grupo: '009554', cota: '0661-00', tipo: 'moto', credito: 21351, custo: 9185.01,
      agio: 3000, entrada: 12185.01, prazo: 29, parcela: 474.74, vencimento: '2026-12-20'
    });
  });
  it('ágio zero é permitido, vazio não', () => {
    expect(montarAnuncio({ ...campos, agio: '0' }).registro.entrada).toBe(9185.01);
    expect(montarAnuncio({ ...campos, agio: '' }).erro).toContain('ágio');
  });
  it('exige moto ou carro e os números', () => {
    expect(montarAnuncio({ ...campos, tipo: '' }).erro).toContain('moto ou carro');
    expect(montarAnuncio({ ...campos, parcela: '' }).erro).toContain('parcela');
    expect(montarAnuncio({ ...campos, prazo: '0' }).erro).toContain('prazo');
    expect(montarAnuncio({ ...campos, vencimento: '' }).erro).toContain('vencimento');
  });
});

const { sugerirAtualizacao, montarAtualizacao } = require('./carteira-publicar-logic.js');
const { montarPendencias } = require('./carteira-logic.js');

const anuncio = { id: 3, grupo: '009016', cota: '1198-00', credito: 28889.87, custo: 7427, agio: 2500, entrada: 9927,
  prazo: 41, parcela: 725.19, vencimento: '2026-12-21' };
const novo = { contemplada: true, credito: 28934.64, prazo: 40, parcela: 709.35, vencimento: '21/01/2027',
  custoDaCarta: 8137.1 };

describe('sugerirAtualizacao', () => {
  it('traz os valores do extrato e mantém o ágio', () => {
    expect(sugerirAtualizacao(anuncio, novo)).toEqual({ credito: 28934.64, prazo: 40, parcela: 709.35,
      vencimento: '2027-01-21', custo: 8137.1, agio: 2500, aviso: '' });
  });

  it('não troca um custo muito diferente do pago no extrato, e avisa', () => {
    const r = sugerirAtualizacao({ ...anuncio, custo: 15000 }, novo);
    expect(r.custo).toBe(15000);
    expect(r.aviso.includes('8.137,10')).toBe(true);
  });

  it('anúncio sem custo ou ágio continua sem', () => {
    expect(sugerirAtualizacao({ ...anuncio, custo: null }, novo)).toMatchObject({ custo: null, agio: null, aviso: '' });
  });
});

describe('montarAtualizacao', () => {
  const novos = { credito: '28934.64', prazo: '40', parcela: '709.35', vencimento: '2027-01-21', custo: '8137.10',
    agio: '2500' };

  it('recalcula a entrada e não toca em reserva, tipo ou grupo', () => {
    expect(montarAtualizacao(novos).registro).toEqual({ credito: 28934.64, prazo: 40, parcela: 709.35,
      vencimento: '2027-01-21', custo: 8137.1, agio: 2500, entrada: 10637.1 });
  });

  it('sem custo e ágio, a entrada anunciada não muda', () => {
    const { registro } = montarAtualizacao({ ...novos, custo: '', agio: '' });
    ['custo', 'agio', 'entrada'].forEach((c) => expect(registro).not.toHaveProperty(c));
  });

  it('recusa campo vazio, zerado ou só um de custo e ágio', () => {
    expect(montarAtualizacao({ ...novos, credito: '' }).erro).toBe('Confira o crédito.');
    expect(montarAtualizacao({ ...novos, prazo: '0' }).erro).toBe('Confira o prazo.');
    expect(montarAtualizacao({ ...novos, vencimento: '' }).erro).toBe('Informe o vencimento.');
    expect(montarAtualizacao({ ...novos, agio: '' }).erro).toBe('Preencha custo e ágio juntos, ou deixe os dois vazios.');
  });
});

describe('anúncio com parcela vencida', () => {
  const aVenda = { id: 1, grupo: '009016', cota: '1198', vinculo: 'confirmada', carta_propria_id: 3,
    ultima_sincronizacao: '2027-01-10', parcelas_a_pagar: 40, parcelas_atraso: 0 };

  it('avisa quando o vencimento anunciado já passou', () => {
    const p = montarPendencias([aVenda], new Map([[3, anuncio]]), '2027-01-10');
    expect(p.map((x) => x.tipo)).toEqual(['anuncio']);
  });

  it('não avisa se vendida ou ainda no prazo', () => {
    expect(montarPendencias([aVenda], new Map([[3, anuncio]]), '2026-12-01')).toHaveLength(0);
    expect(montarPendencias([aVenda], new Map([[3, { ...anuncio, vendida_em: 'x' }]]), '2027-01-10')).toHaveLength(0);
  });
});

describe('ligacoesAutomaticas', () => {
  const { ligacoesAutomaticas } = require('./carteira-publicar-logic.js');
  const cota = (x) => ({ id: 1, grupo: '009034', cota: '49', vinculo: 'confirmada', carta_propria_id: null, ...x });
  const carta = (x) => ({ id: 127, administradora: 'YAMAHA', grupo: '009034', cota: '0049-00', vendida_em: null, ...x });

  it('liga o anúncio aberto do mesmo grupo e cota', () => {
    expect(ligacoesAutomaticas([cota()], [carta()])).toEqual([{ cotaId: 1, cartaId: 127 }]);
  });

  it('não liga anúncio vendido, de outra cota ou de outra administradora', () => {
    expect(ligacoesAutomaticas([cota()], [carta({ vendida_em: '2026-10-01' })])).toEqual([]);
    expect(ligacoesAutomaticas([cota()], [carta({ cota: '0021-00' })])).toEqual([]);
    expect(ligacoesAutomaticas([cota()], [carta({ administradora: 'ELO' })])).toEqual([]);
  });

  it('não mexe em cota já ligada, não confirmada ou transferida', () => {
    expect(ligacoesAutomaticas([cota({ carta_propria_id: 5 })], [carta()])).toEqual([]);
    expect(ligacoesAutomaticas([cota({ vinculo: 'a_confirmar' })], [carta()])).toEqual([]);
    expect(ligacoesAutomaticas([cota({ transferida_em: '2026-12-01' })], [carta()])).toEqual([]);
  });

  it('não escolhe quando há dois cadastros da mesma cota na carteira', () => {
    expect(ligacoesAutomaticas([cota(), cota({ id: 2 })], [carta()])).toEqual([]);
  });

  it('não usa anúncio que já está ligado a outro cadastro', () => {
    expect(ligacoesAutomaticas([cota(), cota({ id: 2, cota: '50', carta_propria_id: 127 })], [carta()])).toEqual([]);
  });
});
