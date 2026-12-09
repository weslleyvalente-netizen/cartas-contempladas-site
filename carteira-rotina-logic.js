// Atualização automática: transforma o que o servidor leu no Newkey em mudanças
// na carteira. Funções puras, sem DOM nem banco. Usa carteira-logic.js e
// newkey-cota-logic.js.

(function () {
  const { titularDoNome: acharTitular, dataDoPortal: dataIsoDoPortal } = typeof module !== 'undefined'
    ? require('./newkey-cota-logic.js')
    : { titularDoNome, dataDoPortal };

  const CAMPOS_COM_HISTORICO = ['portal_situacao', 'portal_data', 'portal_entrega', 'parcelas_pagas',
    'parcelas_a_pagar', 'parcelas_atraso', 'data_vencimento', 'portal_parcela_valor', 'portal_lance_valor',
    'portal_lance_vencimento', 'transferida_em'];

  const chave = (c) => `${c.grupo}/${c.cota}`;
  const inteiroDe = (t) => /^\d+$/.test(t || '') ? Number(t) : null;
  const valorDe = (t) => {
    const m = /[\d.]+,\d{2}/.exec(t || '');
    return m ? Number(m[0].replace(/\./g, '').replace(',', '.')) : null;
  };
  const nomeLido = (leitura) => String(leitura.campos.lblCD_Cota || '').trim().split(/\s+/).slice(2).join(' ');
  const semNulos = (objeto) => Object.fromEntries(Object.entries(objeto).filter(([, v]) => v !== null));

  function listaParaServidor(titulares, cotas, cartas) {
    const ativos = titulares.filter((t) => t.ativo);
    const idsAtivos = new Set(ativos.map((t) => t.id));
    return {
      titulares: ativos.map((t) => ({ id: t.id, nomes: t.nomes_portal })),
      cotas: cotas.filter((c) => c.vinculo === 'confirmada' && idsAtivos.has(c.titular_id)
          && !c.data_cancelamento && c.parcelas_a_pagar !== 0
          && !(c.transferida_em && cartas.get(c.carta_propria_id)?.vendida_em))
        .map((c) => ({ id: c.id, titular_id: c.titular_id, grupo: c.grupo, cota: c.cota })),
      conhecidas: cotas.map(chave)
    };
  }

  // Parcelas e datas lidas na Posição do Consorciado.
  function parcelasDe(campos, quitada) {
    const lidos = semNulos({
      parcelas_atraso: inteiroDe(campos.lblNO_PC_EM_Atraso),
      parcelas_pagas: inteiroDe(campos.lblQT_Pcls_Paga),
      portal_assembleia: quitada ? null : dataIsoDoPortal(campos.lblDT_Assembleia),
      data_vencimento: quitada ? null : dataIsoDoPortal(campos.lblDT_Vencimento),
      portal_parcela_valor: quitada ? null : valorDe(campos.lblVL_Contribuicao),
      portal_entrega: dataIsoDoPortal(campos.lblDT_Entrega_Bem)
    });
    if (quitada) lidos.parcelas_a_pagar = 0;
    return lidos;
  }

  function contemplacaoDe(leitura, cota, quitada) {
    const data = dataIsoDoPortal(leitura.campos.lblDT_Contemplacao);
    const desclassificada = dataIsoDoPortal(leitura.campos.lblDT_Descl_Contemplacao);
    const letra = String(leitura.campos.lblST_Sorteio_Lance || '').trim().charAt(0).toUpperCase();
    const semLance = { portal_lance_valor: null, portal_lance_vencimento: null };
    if (desclassificada && (!data || desclassificada >= data)) {
      return { portal_situacao: 'desclassificada', portal_data: null, portal_tipo: null, ...semLance };
    }
    if (!data) return { portal_situacao: 'nao_contemplada', portal_data: null, portal_tipo: null, ...semLance };

    const tipo = letra === 'L' ? { portal_tipo: 'lance' } : letra === 'S' ? { portal_tipo: 'sorteio' } : {};
    if (!leitura.boletos && !quitada) {
      // Sem a tela de cobrança não dá para saber do lance: vale o que já se
      // sabia desta mesma contemplação; senão, fica "Conferir no Newkey".
      if (['contemplada', 'lance_a_pagar'].includes(cota.portal_situacao) && cota.portal_data === data) return {};
      return { portal_situacao: null, data_contemplacao: data, ...tipo };
    }
    const abertos = (leitura.boletos || []).filter((b) => /LANCE/i.test(b.historico) && valorDe(b.total) > 0);
    const lance = abertos.length ? {
      portal_lance_valor: Math.round(abertos.reduce((s, b) => s + valorDe(b.total), 0) * 100) / 100,
      portal_lance_vencimento: abertos.map((b) => dataIsoDoPortal(b.vencimento)).filter(Boolean).sort()[0] || null
    } : semLance;
    return { portal_situacao: abertos.length ? 'lance_a_pagar' : 'contemplada', portal_data: data, ...tipo, ...lance };
  }

  function registroDaLeitura(cota, leitura, titulares) {
    const marcas = {
      portal_consultado_em: leitura.lido_em, ultima_sincronizacao: leitura.lido_em, ausente_na_ultima: false
    };
    if (!acharTitular(nomeLido(leitura), titulares.map((t) => ({ ...t, ativo: true })))) {
      return { ...marcas, transferida_em: cota.transferida_em || leitura.lido_em };
    }
    const quitada = /QUITADO/i.test(leitura.campos.lblNMSituacaoCobranca || '');
    return {
      ...parcelasDe(leitura.campos, quitada), ...contemplacaoDe(leitura, cota, quitada), ...marcas,
      transferida_em: null
    };
  }

  function alteracoesDe(cota, registro) {
    return CAMPOS_COM_HISTORICO.filter((campo) => campo in registro).flatMap((campo) => {
      const de = cota[campo] ?? null;
      const para = registro[campo];
      // Primeira vez que o dado é lido não é uma mudança.
      if (de === null && (para === null || campo === 'portal_parcela_valor')) return [];
      return String(de) === String(para) ? [] : [{ campo, de, para }];
    });
  }

  const legivel = (leitura) =>
    inteiroDe(leitura.campos.lblNO_PC_EM_Atraso) !== null || inteiroDe(leitura.campos.lblQT_Pcls_Paga) !== null;

  function mudancasDaRodada(situacao, titulares, cotas, cartas) {
    const atualizacoes = [];
    for (const cota of cotas) {
      const leitura = situacao.leituras[cota.id];
      if (!leitura || cota.vinculo !== 'confirmada' || chave(leitura) !== chave(cota) || !legivel(leitura)) continue;
      if (cota.portal_consultado_em && Date.parse(leitura.lido_em) <= Date.parse(cota.portal_consultado_em)) continue;
      const registro = registroDaLeitura(cota, leitura, titulares);
      atualizacoes.push({ cota, registro, alteracoes: alteracoesDe(cota, registro) });
    }

    const novas = [];
    for (const leitura of situacao.novas) {
      const titular = acharTitular(nomeLido(leitura), titulares);
      const contrato = String(leitura.campos.lblID_Documento || '').replace(/\D/g, '').replace(/^0+/, '');
      if (!titular || !contrato || !legivel(leitura)) continue;
      if (cotas.some((c) => c.contrato === contrato || chave(c) === chave(leitura))) continue;
      const { transferida_em: _, ...registro } = registroDaLeitura({}, leitura, titulares);
      novas.push({
        ...registro, titular_id: titular.id, contrato, grupo: leitura.grupo, cota: leitura.cota,
        vinculo: 'a_confirmar', bem: leitura.campos.lblPlnVendaNM_Bem || null,
        valor_bem: valorDe(leitura.campos.lblVL_Bem)
      });
    }
    return { atualizacoes, novas };
  }

  const exportados = { listaParaServidor, mudancasDaRodada };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportados;
  else Object.assign(window, exportados);
})();
