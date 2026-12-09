const { listaParaServidor, mudancasDaRodada } = require('./carteira-rotina-logic.js');
const { situacaoDaCota, montarPendencias, calcularResumo } = require('./carteira-logic.js');

const titulares = [{ id: 1, nomes_portal: ['Maria da Silva'], ativo: true }];
const cota = (extra) => ({
  id: 10, titular_id: 1, contrato: '111', grupo: '009035', cota: '668', vinculo: 'confirmada',
  parcelas_pagas: 1, parcelas_a_pagar: 40, parcelas_atraso: 0, data_vencimento: '2026-11-20',
  portal_situacao: 'nao_contemplada', portal_consultado_em: '2026-12-01T12:00:00+00:00', ...extra
});
const campos = (extra) => ({
  lblCD_Cota: '009035   0668-00   MARIA DA SILVA', lblID_Documento: '0000000111', lblNMSituacaoCobranca: 'NORMAL',
  lblNO_PC_EM_Atraso: '000', lblQT_Pcls_Paga: '002', lblDT_Vencimento: '21/12/2026',
  lblVL_Contribuicao: 'R$  1.651,06', lblDT_Assembleia: '28/12/2026', lblDT_Contemplacao: '',
  lblST_Sorteio_Lance: '', lblDT_Descl_Contemplacao: '', lblDT_Entrega_Bem: '', lblVL_Bem: '28.856,00',
  lblPlnVendaNM_Bem: 'CROSSER 150', ...extra
});
const leitura = (extra, boletos = []) => ({
  id: 10, titular_id: 1, grupo: '009035', cota: '668', lido_em: '2026-12-09T09:01:00-03:00',
  campos: campos(extra), boletos
});
const rodada = (l, c = cota(), cartas = new Map()) =>
  mudancasDaRodada({ leituras: { 10: l }, novas: [] }, titulares, [c], cartas);
const registro = (l, c) => rodada(l, c).atualizacoes[0].registro;
const lance = { historico: '013-0 RECBTO LANCE DILUID', vencimento: '09/12/2026', total: '6.772,13' };

describe('listaParaServidor', () => {
  it('envia só as cotas a acompanhar e todas as conhecidas', () => {
    const cotas = [cota(), cota({ id: 2, cota: '1', data_cancelamento: '2026-01-01' }),
      cota({ id: 3, cota: '2', parcelas_a_pagar: 0 }), cota({ id: 4, cota: '3', vinculo: 'excluida' }),
      cota({ id: 5, cota: '4', transferida_em: '2026-12-01', carta_propria_id: 7 })];
    const lista = listaParaServidor(titulares, cotas, new Map([[7, { vendida_em: '2026-11-01' }]]));
    expect(lista.titulares).toEqual([{ id: 1, nomes: ['Maria da Silva'] }]);
    expect(lista.cotas).toEqual([{ id: 10, titular_id: 1, grupo: '009035', cota: '668' }]);
    expect(lista.conhecidas).toHaveLength(5);
  });
});

describe('mudancasDaRodada', () => {
  it('atualiza parcelas, vencimento, valor e assembleia', () => {
    expect(registro(leitura())).toMatchObject({
      parcelas_pagas: 2, parcelas_atraso: 0, data_vencimento: '2026-12-21', portal_parcela_valor: 1651.06,
      portal_assembleia: '2026-12-28', portal_situacao: 'nao_contemplada', portal_lance_valor: null,
      portal_consultado_em: '2026-12-09T09:01:00-03:00', ultima_sincronizacao: '2026-12-09T09:01:00-03:00',
      transferida_em: null
    });
  });

  it('não toca em campos manuais nem no vínculo', () => {
    const r = registro(leitura());
    ['estrategia', 'observacoes', 'carta_propria_id', 'vinculo', 'valor_bem', 'bem'].forEach((campo) =>
      expect(r).not.toHaveProperty(campo));
  });

  it('lance em aberto vira lance a pagar com valor e prazo', () => {
    const r = registro(leitura({ lblDT_Contemplacao: '26/11/2026', lblST_Sorteio_Lance: 'LL 37.9999 %.' }, [lance]));
    expect(r).toMatchObject({ portal_situacao: 'lance_a_pagar', portal_data: '2026-11-26', portal_tipo: 'lance',
      portal_lance_valor: 6772.13, portal_lance_vencimento: '2026-12-09' });
  });

  it('contemplada sem boleto de lance', () => {
    const r = registro(leitura({ lblDT_Contemplacao: '26/11/2026', lblST_Sorteio_Lance: 'SO' }));
    expect(r).toMatchObject({ portal_situacao: 'contemplada', portal_tipo: 'sorteio' });
  });

  it('boletos ilegíveis não derrubam o que já se sabia', () => {
    const antiga = cota({ portal_situacao: 'lance_a_pagar', portal_data: '2026-11-26', portal_lance_valor: 10 });
    const r = registro(leitura({ lblDT_Contemplacao: '26/11/2026' }, null), antiga);
    expect(r).not.toHaveProperty('portal_situacao');
    expect(r).not.toHaveProperty('portal_lance_valor');
  });

  it('contemplação nova sem saber do lance fica para conferir', () => {
    const r = registro(leitura({ lblDT_Contemplacao: '26/11/2026' }, null));
    expect(r).toMatchObject({ portal_situacao: null, data_contemplacao: '2026-11-26' });
    expect(situacaoDaCota({ ...cota(), ...r })).toBe('conferir');
  });

  it('quitada zera as restantes e não mexe no vencimento', () => {
    const r = registro(leitura({ lblNMSituacaoCobranca: 'QUITADO', lblDT_Contemplacao: '23/04/2026' }, null));
    expect(r).toMatchObject({ parcelas_a_pagar: 0, portal_situacao: 'contemplada' });
    expect(r).not.toHaveProperty('data_vencimento');
    expect(r).not.toHaveProperty('portal_parcela_valor');
  });

  it('nome diferente marca transferida e não mexe no resto', () => {
    const r = registro(leitura({ lblCD_Cota: '009035   0668-00   OUTRA PESSOA' }));
    expect(r.transferida_em).toBe('2026-12-09T09:01:00-03:00');
    expect(r).not.toHaveProperty('parcelas_pagas');
    expect(r).not.toHaveProperty('portal_situacao');
  });

  it('ignora leitura mais velha que a última conferência, incompleta ou de outra cota', () => {
    expect(rodada(leitura(), cota({ portal_consultado_em: '2026-12-09T13:00:00+00:00' })).atualizacoes).toHaveLength(0);
    expect(rodada(leitura({ lblNO_PC_EM_Atraso: '', lblQT_Pcls_Paga: '' })).atualizacoes).toHaveLength(0);
    expect(rodada({ ...leitura(), cota: '669' }).atualizacoes).toHaveLength(0);
  });

  it('lista o que mudou, sem contar o valor da parcela que nunca existiu', () => {
    const campos = rodada(leitura()).atualizacoes[0].alteracoes.map((a) => a.campo);
    expect(campos).toEqual(['parcelas_pagas', 'data_vencimento']);
  });

  it('cota nova entra como A confirmar, uma vez só', () => {
    const nova = { ...leitura(), id: undefined, grupo: '009012', cota: '208',
      campos: campos({ lblCD_Cota: '009012   0208-00   MARIA DA SILVA', lblID_Documento: '0000000222' }) };
    const r = mudancasDaRodada({ leituras: {}, novas: [nova] }, titulares, [cota()], new Map());
    expect(r.novas[0]).toMatchObject({ titular_id: 1, contrato: '222', grupo: '009012', cota: '208',
      vinculo: 'a_confirmar', bem: 'CROSSER 150', valor_bem: 28856, parcelas_pagas: 2 });
    const jaTem = mudancasDaRodada({ leituras: {}, novas: [nova] }, titulares,
      [cota({ contrato: '222', vinculo: 'excluida' })], new Map());
    expect(jaTem.novas).toHaveLength(0);
  });
});

describe('transferida, vendida e quitada', () => {
  const hoje = '2026-12-09';
  const transferida = cota({ transferida_em: '2026-12-09', ultima_sincronizacao: hoje });

  it('transferida sai dos totais e avisa', () => {
    expect(situacaoDaCota(transferida)).toBe('transferida');
    expect(montarPendencias([transferida], new Map(), hoje)[0].tipo).toBe('transferida');
    expect(calcularResumo([transferida], new Map(), []).confirmadas).toBe(0);
  });

  it('vendida e transferida continua vendida, sem aviso', () => {
    const cartas = new Map([[7, { vendida_em: '2026-11-01' }]]);
    const vendida = { ...transferida, carta_propria_id: 7, parcelas_atraso: 2 };
    expect(situacaoDaCota(vendida, cartas.get(7))).toBe('vendida');
    expect(montarPendencias([vendida], cartas, hoje)).toHaveLength(0);
  });

  it('vendida ainda no seu nome avisa o atraso', () => {
    const cartas = new Map([[7, { vendida_em: '2026-11-01' }]]);
    const p = montarPendencias([cota({ carta_propria_id: 7, parcelas_atraso: 2, portal_assembleia: '2026-12-28' })],
      cartas, hoje);
    expect(p).toHaveLength(1);
    expect(p[0].tipo).toBe('atraso');
  });

  it('quitada não conta como desatualizada', () => {
    const quitada = cota({ parcelas_a_pagar: 0, ultima_sincronizacao: '2026-01-01' });
    expect(montarPendencias([quitada], new Map(), hoje).filter((p) => p.tipo === 'desatualizada')).toHaveLength(0);
  });
});
