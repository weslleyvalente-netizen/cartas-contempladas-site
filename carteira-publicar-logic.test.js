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
