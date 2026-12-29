const { resolverAgio, formatarDataISOParaBR, mesclarCartas, mesclarVendidas, ID_OFFSET_PROPRIAS } = require('./cartas-logic.js');

describe('resolverAgio', () => {
  it('usa o ágio da própria carta quando definido', () => {
    const carta = { agio: 300 };
    const parceiro = { agio_padrao: 100 };
    expect(resolverAgio(carta, parceiro, 50)).toBe(300);
  });

  it('usa o ágio padrão do parceiro quando a carta não tem override', () => {
    const carta = { agio: null };
    const parceiro = { agio_padrao: 100 };
    expect(resolverAgio(carta, parceiro, 50)).toBe(100);
  });

  it('usa o ágio global quando nem a carta nem o parceiro têm valor', () => {
    const carta = { agio: null };
    const parceiro = { agio_padrao: null };
    expect(resolverAgio(carta, parceiro, 50)).toBe(50);
  });
});

describe('formatarDataISOParaBR', () => {
  it('converte YYYY-MM-DD para DD/MM/YYYY', () => {
    expect(formatarDataISOParaBR('2026-09-12')).toBe('12/09/2026');
  });
});

describe('mesclarCartas', () => {
  const parceiros = [
    { id: 1, nome: 'Parceiro Principal', ativo: true, agio_padrao: null },
    { id: 2, nome: 'Jorge Consórcios', ativo: false, agio_padrao: 200 }
  ];

  it('aplica o ágio à entrada das cartas de parceiros ativos, com id único e numero de exibição separado', () => {
    const cartasParceiros = [
      { id: 10, numero_sequencial: 307, parceiro_id: 1, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros, parceiros, cartasProprias: [], agioPadraoGlobal: 400 });
    expect(resultado).toHaveLength(1);
    expect(resultado[0].entrada).toBe(9400);
    expect(resultado[0].id).toBe(10);
    expect(resultado[0].numero).toBe(307);
    expect(resultado[0].origem).toBe('parceiro');
    expect(resultado[0].vencimento).toBe(20);
  });

  it('omite cartas de parceiros desligados (ativo=false)', () => {
    const cartasParceiros = [
      { id: 11, numero_sequencial: 200, parceiro_id: 2, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros, parceiros, cartasProprias: [], agioPadraoGlobal: 400 });
    expect(resultado).toHaveLength(0);
  });

  it('inclui cartas próprias sem ágio, com id deslocado, numero de exibição e data formatada', () => {
    const cartasProprias = [
      { id: 5, numero_sequencial: 3, credito: 30000, entrada: 15000, prazo: 24, parcela: 1200, vencimento: '2026-09-12', administradora: 'HONDA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros: [], parceiros, cartasProprias, agioPadraoGlobal: 400 });
    expect(resultado).toHaveLength(1);
    expect(resultado[0].entrada).toBe(15000);
    expect(resultado[0].id).toBe(5 + ID_OFFSET_PROPRIAS);
    expect(resultado[0].numero).toBe(3);
    expect(resultado[0].origem).toBe('propria');
    expect(resultado[0].vencimento).toBe(12);
  });

  it('marca entrada_baixa quando entrada/credito < 0.3', () => {
    const cartasProprias = [
      { id: 1, numero_sequencial: 1, credito: 20000, entrada: 5000, prazo: 24, parcela: 800, vencimento: '2026-01-01', administradora: 'HONDA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros: [], parceiros, cartasProprias, agioPadraoGlobal: 0 });
    expect(resultado[0].entrada_baixa).toBe(true);
  });

  it('retorna cartas próprias antes das cartas de parceiros', () => {
    const cartasParceiros = [
      { id: 20, numero_sequencial: 300, parceiro_id: 1, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: null }
    ];
    const cartasProprias = [
      { id: 9, numero_sequencial: 2, credito: 30000, entrada: 15000, prazo: 24, parcela: 1200, vencimento: '2026-09-12', administradora: 'HONDA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros, parceiros, cartasProprias, agioPadraoGlobal: 0 });
    expect(resultado).toHaveLength(2);
    expect(resultado[0].id).toBe(9 + ID_OFFSET_PROPRIAS);
    expect(resultado[0].numero).toBe(2);
    expect(resultado[0].origem).toBe('propria');
    expect(resultado[1].id).toBe(20);
    expect(resultado[1].numero).toBe(300);
    expect(resultado[1].origem).toBe('parceiro');
  });

  it('gera ids diferentes para cartas de origens diferentes que compartilham o mesmo numero_sequencial (regressão do bug de colisão)', () => {
    const cartasParceiros = [
      { id: 30, numero_sequencial: 1, parceiro_id: 1, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: null }
    ];
    const cartasProprias = [
      { id: 1, numero_sequencial: 1, credito: 30000, entrada: 15000, prazo: 24, parcela: 1200, vencimento: '2026-09-12', administradora: 'HONDA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros, parceiros, cartasProprias, agioPadraoGlobal: 0 });
    expect(resultado[0].numero).toBe(1);
    expect(resultado[1].numero).toBe(1);
    expect(resultado[0].id).not.toBe(resultado[1].id);
  });

  it('omite carta própria reservada (reservada_por preenchido)', () => {
    const cartasProprias = [
      { id: 2, numero_sequencial: 4, credito: 20000, entrada: 8000, prazo: 24, parcela: 900, vencimento: '2026-05-01', administradora: 'HONDA', reservada_por: 'João', vendida_em: null }
    ];
    const resultado = mesclarCartas({ cartasParceiros: [], parceiros, cartasProprias, agioPadraoGlobal: 0 });
    expect(resultado).toHaveLength(0);
  });

  it('omite carta própria vendida (vendida_em preenchido)', () => {
    const cartasProprias = [
      { id: 3, numero_sequencial: 5, credito: 20000, entrada: 8000, prazo: 24, parcela: 900, vencimento: '2026-05-01', administradora: 'HONDA', reservada_por: null, vendida_em: '2026-08-01T12:00:00.000Z' }
    ];
    const resultado = mesclarCartas({ cartasParceiros: [], parceiros, cartasProprias, agioPadraoGlobal: 0 });
    expect(resultado).toHaveLength(0);
  });

  it('omite carta de parceiro reservada ou vendida mesmo com parceiro ativo', () => {
    const cartasParceiros = [
      { id: 40, numero_sequencial: 301, parceiro_id: 1, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: 'Maria', vendida_em: null },
      { id: 41, numero_sequencial: 302, parceiro_id: 1, credito: 20000, entrada: 9000, agio: null, prazo: 30, parcela: 500, vencimento: '20/08/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: '2026-08-01T12:00:00.000Z' }
    ];
    const resultado = mesclarCartas({ cartasParceiros, parceiros, cartasProprias: [], agioPadraoGlobal: 0 });
    expect(resultado).toHaveLength(0);
  });
});

describe('mesclarVendidas', () => {
  const parceiros = [
    { id: 1, nome: 'Parceiro Principal', ativo: true, agio_padrao: null }
  ];

  it('inclui só cartas próprias vendidas, com identificacao grupo/cota e data formatada', () => {
    const cartasProprias = [
      { id: 5, numero_sequencial: 2, grupo: '009554', cota: '0661-00', tipo: 'carro', credito: 34496.46, entrada: 18218.51, prazo: 25, parcela: 829.14, vencimento: '2026-08-20', administradora: 'YAMAHA', reservada_por: 'Carlos', vendida_em: '2026-08-10T10:00:00.000Z' },
      { id: 6, numero_sequencial: 1, grupo: '008097', cota: '0091-00', tipo: 'moto', credito: 18148.35, entrada: 9185.01, prazo: 29, parcela: 474.74, vencimento: '2026-09-08', administradora: 'YAMAHA', reservada_por: null, vendida_em: null }
    ];
    const resultado = mesclarVendidas({ cartasProprias, cartasParceiros: [], parceiros });
    expect(resultado).toHaveLength(1);
    expect(resultado[0].numero).toBe(2);
    expect(resultado[0].dbId).toBe(5);
    expect(resultado[0].tabela).toBe('cartas_proprias');
    expect(resultado[0].origem).toBe('propria');
    expect(resultado[0].identificacao).toBe('009554 / 0661-00');
    expect(resultado[0].vencimento).toBe('20/08/2026');
    expect(resultado[0].compradoPor).toBe('Carlos');
  });

  it('inclui cartas de parceiros vendidas, com identificacao código e nome do parceiro', () => {
    const cartasParceiros = [
      { id: 30, numero_sequencial: 300, parceiro_id: 1, codigo: '260607', tipo: 'moto', credito: 18164, entrada: 7810, prazo: 27, parcela: 602.23, vencimento: '12/09/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: '2026-08-11T10:00:00.000Z' }
    ];
    const resultado = mesclarVendidas({ cartasProprias: [], cartasParceiros, parceiros });
    expect(resultado).toHaveLength(1);
    expect(resultado[0].numero).toBe(300);
    expect(resultado[0].dbId).toBe(30);
    expect(resultado[0].tabela).toBe('cartas_parceiros');
    expect(resultado[0].origem).toBe('Parceiro Principal');
    expect(resultado[0].identificacao).toBe('260607');
    expect(resultado[0].vencimento).toBe('12/09/2026');
    expect(resultado[0].compradoPor).toBe(null);
  });

  it('ordena por vendida_em decrescente (venda mais recente primeiro), misturando origens', () => {
    const cartasProprias = [
      { id: 1, numero_sequencial: 1, grupo: 'G1', cota: 'C1', tipo: 'moto', credito: 1, entrada: 1, prazo: 1, parcela: 1, vencimento: '2026-01-01', administradora: 'YAMAHA', reservada_por: null, vendida_em: '2026-08-01T00:00:00.000Z' }
    ];
    const cartasParceiros = [
      { id: 2, numero_sequencial: 2, parceiro_id: 1, codigo: 'C2', tipo: 'moto', credito: 1, entrada: 1, prazo: 1, parcela: 1, vencimento: '01/01/2026', administradora: 'YAMAHA', reservada_por: null, vendida_em: '2026-08-15T00:00:00.000Z' }
    ];
    const resultado = mesclarVendidas({ cartasProprias, cartasParceiros, parceiros });
    expect(resultado).toHaveLength(2);
    expect(resultado[0].dbId).toBe(2);
    expect(resultado[1].dbId).toBe(1);
  });
});

describe('contabilidade das vendidas', () => {
  const { mesDaVenda, filtrarVendidas, resumirVendidas, gerarCsvVendidas } = require('./cartas-logic.js');
  const parceiros = [{ id: 1, nome: 'Marinho', agio_padrao: 1000 }];
  const propria = (x) => ({ id: 1, numero_sequencial: 1001, grupo: '009034', cota: '0049-00', tipo: 'carro',
    credito: 38000, custo: 16000, entrada: 17500, prazo: 46, parcela: 658.33, vencimento: '2027-01-12',
    administradora: 'YAMAHA', reservada_por: 'Ana', vendida_em: '2026-12-10T15:00:00.000Z', ...x });
  const parceira = { id: 2, numero_sequencial: 200, parceiro_id: 1, codigo: 'C9', tipo: 'moto', credito: 18000,
    entrada: 7000, agio: null, prazo: 27, parcela: 600, vencimento: '12/09/2026', administradora: 'YAMAHA',
    reservada_por: null, vendida_em: '2026-11-20T15:00:00.000Z' };
  const todas = () => mesclarVendidas({ cartasProprias: [propria()], cartasParceiros: [parceira], parceiros,
    agioPadraoGlobal: 500 });

  it('própria: lucro é entrada menos custo', () => {
    expect(todas()[0]).toMatchObject({ entrada: 17500, custo: 16000, lucro: 1500 });
  });

  it('parceiro: entrada do cliente soma o ágio, e o ágio é o lucro', () => {
    expect(todas()[1]).toMatchObject({ entrada: 8000, custo: 7000, lucro: 1000, origem: 'Marinho' });
  });

  it('própria sem custo fica sem lucro e fora da soma', () => {
    const lista = mesclarVendidas({ cartasProprias: [propria(), propria({ id: 3, custo: null })],
      cartasParceiros: [], parceiros, agioPadraoGlobal: 0 });
    expect(resumirVendidas(lista)).toEqual({ quantidade: 2, credito: 76000, entradas: 35000, custo: 16000,
      lucro: 1500, semCusto: 1 });
  });

  it('o mês é o do dia em que foi marcada como vendida, no horário local', () => {
    expect(mesDaVenda(new Date(2026, 11, 31, 23, 0).toISOString())).toBe('2026-12');
  });

  it('filtra por mês e por origem', () => {
    expect(filtrarVendidas(todas(), { mes: '2026-12', origem: '' })).toHaveLength(1);
    expect(filtrarVendidas(todas(), { mes: '', origem: '' })).toHaveLength(2);
    expect(filtrarVendidas(todas(), { mes: '', origem: 'Marinho' })[0].numero).toBe(200);
    expect(filtrarVendidas(todas(), { mes: '2026-12', origem: 'Marinho' })).toHaveLength(0);
  });

  it('planilha com ponto e vírgula, vírgula decimal e sem fórmula vinda de texto', () => {
    const csv = gerarCsvVendidas(mesclarVendidas({ cartasProprias: [propria({ reservada_por: '=1+1; "x"' })],
      cartasParceiros: [], parceiros, agioPadraoGlobal: 0 }));
    const [cabecalho, linha] = csv.split('\r\n');
    expect(cabecalho).toContain('Vendida em;Número;Origem');
    expect(linha).toContain('17500,00;16000,00;1500,00');
    expect(linha).toContain(`"'=1+1; ""x"""`);
  });
});

describe('criarClientePublico', () => {
  const { criarClientePublico } = require('./cartas-logic.js');
  it('nunca usa o login do admin guardado no navegador', () => {
    const chamadas = [];
    criarClientePublico({ createClient: (...args) => { chamadas.push(args); return 'cliente'; } }, 'url', 'chave');
    expect(chamadas[0].slice(0, 2)).toEqual(['url', 'chave']);
    expect(chamadas[0][2].auth).toEqual({ persistSession: false, autoRefreshToken: false,
      detectSessionInUrl: false, storageKey: 'site-publico' });
  });
});
