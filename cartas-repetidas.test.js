const { cartaRepetida, avisoDeRepetida, temGrupoECota } = require('./cartas-repetidas.js');

const cartas = [
  { id: 1, numero_sequencial: 6, administradora: 'YAMAHA', grupo: '009016', cota: '1198-00', vendida_em: null },
  { id: 2, numero_sequencial: 4, administradora: 'Yamaha ', grupo: '8034', cota: '114', vendida_em: '2026-11-01' }
];
const nova = (grupo, cota, administradora = 'Yamaha') => ({ administradora, grupo, cota });

describe('cartaRepetida', () => {
  it('acha a mesma cota escrita de outro jeito', () => {
    expect(cartaRepetida(cartas, nova('9016', '1198')).id).toBe(1);
    expect(cartaRepetida(cartas, nova('009016', '1198-00', 'yamaha')).id).toBe(1);
  });

  it('vendida também conta', () => {
    expect(cartaRepetida(cartas, nova('008034', '0114-00')).id).toBe(2);
  });

  it('editar o próprio anúncio não é repetição', () => {
    expect(cartaRepetida(cartas, nova('9016', '1198'), '1')).toBeNull();
  });

  it('outra administradora, outra cota ou sem número não repetem', () => {
    expect(cartaRepetida(cartas, nova('9016', '1198', 'Honda'))).toBeNull();
    expect(cartaRepetida(cartas, nova('9016', '1199'))).toBeNull();
    expect(cartaRepetida(cartas, nova('', ''))).toBeNull();
  });
});

describe('avisoDeRepetida', () => {
  it('diz o que fazer conforme a situação', () => {
    expect(avisoDeRepetida(cartas[0])).toBe('Esta cota já está anunciada (nº 6). Edite o anúncio que já existe.');
    expect(avisoDeRepetida(cartas[1]))
      .toBe('Esta cota já foi vendida (nº 4). Para anunciar de novo, desfaça a venda no admin.');
  });
});

describe('temGrupoECota', () => {
  it('exige número nos dois', () => {
    expect(temGrupoECota(nova('9016', '1198'))).toBe(true);
    expect(temGrupoECota(nova('9016', ''))).toBe(false);
    expect(temGrupoECota(nova('abc', '1'))).toBe(false);
  });
});
