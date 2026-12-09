// Atualização automática na tela: manda a lista de cotas ao servidor, busca o
// que ele leu no Newkey e grava com o login do admin. A primeira gravação só
// acontece com o clique em "Gravar", para conferência.

const ESPERA_DA_RODADA = 5000;
const rotina = { pendente: null, ocupada: false };

function statusDaRotina(texto, erro = false) {
    $('rotinaStatus').textContent = texto;
    $('rotinaStatus').classList.toggle('carteira-alerta', erro);
}

async function tokenDoAdmin() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    return session ? session.access_token : null;
}

function resumoDaRodada(rodada) {
    if (!rodada) return 'Atualização automática: nenhuma rodada ainda.';
    const falhas = rodada.falhas.length
        ? ` Falharam: ${rodada.falhas.map((f) => `${f.grupo}/${f.cota}`).join(', ')}.` : '';
    const parou = rodada.interrompida ? ` Parou antes do fim: ${rodada.interrompida}` : '';
    return `Newkey lido em ${new Date(rodada.fim).toLocaleString('pt-BR')}: `
        + `${rodada.lidas} de ${rodada.total} cotas.${falhas}${parou}`;
}

function valorLegivel(campo, v) {
    if (v === null || v === undefined) return 'vazio';
    if (campo === 'portal_situacao') return ROTULO_CONTEMPLACAO[v] || v;
    if (campo === 'transferida_em') return 'outro nome';
    if (campo === 'portal_parcela_valor' || campo === 'portal_lance_valor') return moeda(Number(v));
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatarDataBr(v) : String(v);
}

const linhaDaMudanca = (m) =>
    `<li><strong>${escapar(m.cota)}</strong> <span>${escapar(ROTULO_CAMPO[m.campo] || m.campo)}: `
    + `${escapar(valorLegivel(m.campo, m.de))} → ${escapar(valorLegivel(m.campo, m.para))}</span></li>`;

const mudancasEmLinhas = (atualizacoes) => atualizacoes.flatMap(({ cota, alteracoes }) =>
    alteracoes.map((a) => ({ cota: `${cota.grupo}/${cota.cota}`, ...a })));

function mostrarConferencia({ atualizacoes, novas }) {
    const linhas = mudancasEmLinhas(atualizacoes).map(linhaDaMudanca).concat(novas.map((n) =>
        `<li><strong>${escapar(n.grupo)}/${escapar(n.cota)}</strong> <span>cota nova: entra em "A confirmar"</span></li>`));
    $('rotinaResumo').textContent = `Primeira atualização: confira antes de gravar. ${atualizacoes.length} cota(s) lida(s), `
        + `${linhas.length} mudança(s). Depois desta, a gravação passa a ser automática.`;
    $('rotinaMudancas').innerHTML = linhas.join('') || '<li>Nenhuma mudança nos dados, só a data da conferência.</li>';
    $('rotinaBox').style.display = 'block';
}

async function gravarMudancas({ atualizacoes, novas }, rodada) {
    const feitas = [];
    for (const { cota, registro, alteracoes } of atualizacoes) {
        // Só grava se ninguém gravou algo mais novo (outro aparelho, ou conferência à mão).
        const gravada = await banco(supabaseClient.from('carteira_cotas').update(registro).eq('id', cota.id)
            .or(`portal_consultado_em.is.null,portal_consultado_em.lt."${registro.portal_consultado_em}"`)
            .select('id'));
        if (!gravada) return false;
        if (!gravada.length) continue;
        feitas.push({ cota, alteracoes });
        // A mudança de situação já é registrada pelo banco.
        const historico = alteracoes.filter((a) => a.campo !== 'portal_situacao').map((a) => ({
            cota_id: cota.id, campo: a.campo,
            de: a.de === null ? null : String(a.de), para: a.para === null ? null : String(a.para)
        }));
        if (historico.length && !await banco(supabaseClient.from('carteira_alteracoes').insert(historico))) return false;
    }
    for (const nova of novas) {
        const { error } = await supabaseClient.from('carteira_cotas').insert(nova);
        if (error && error.code !== '23505') {
            mostrarErro(error.message);
            return false;
        }
    }
    if (rodada) {
        const { id, origem, inicio, fim, total, lidas, interrompida, falhas } = rodada;
        const registrada = await banco(supabaseClient.from('carteira_rodadas').upsert({
            rodada: id, origem, inicio, fim, total, lidas, interrompida, falhas,
            mudancas: mudancasEmLinhas(feitas).concat(novas.map((n) => ({ cota: `${n.grupo}/${n.cota}`, campo: 'nova' })))
        }, { onConflict: 'rodada', ignoreDuplicates: true }));
        if (!registrada) return false;
    }
    return true;
}

// Envia a lista atual e devolve o que o servidor tem.
async function consultarServidor(token) {
    const lista = listaParaServidor(estado.titulares, estado.cotas, estado.cartas);
    await chamarServidor('/carteira/lista', token, { method: 'POST', body: JSON.stringify(lista) });
    return chamarServidor('/carteira/rodada', token);
}

async function aplicarSituacao(situacao) {
    const mudancas = mudancasDaRodada(situacao, estado.titulares, estado.cotas, estado.cartas);
    statusDaRotina(resumoDaRodada(situacao.rodada),
        Boolean(situacao.rodada && (situacao.rodada.interrompida || situacao.rodada.falhas.length)));
    $('rotinaBox').style.display = 'none';
    rotina.pendente = null;
    if (!situacao.rodada) return;

    const { data: anteriores, error } = await supabaseClient.from('carteira_rodadas').select('id').limit(1);
    if (error) return statusDaRotina('Atualização automática: falta preparar o banco (carteira-03-rotina.sql).', true);
    const temMudanca = mudancas.atualizacoes.length || mudancas.novas.length;
    if (!anteriores.length) {
        if (!temMudanca) return;
        rotina.pendente = { mudancas, rodada: situacao.rodada };
        return mostrarConferencia(mudancas);
    }
    if (temMudanca && await gravarMudancas(mudancas, situacao.rodada)) await carregarTudo();
}

async function acompanharRodada(token, situacao) {
    while (situacao.andamento) {
        statusDaRotina(`Lendo o Newkey: ${situacao.andamento.feitas} de ${situacao.andamento.total} cotas…`);
        await new Promise((ok) => setTimeout(ok, ESPERA_DA_RODADA));
        situacao = await chamarServidor('/carteira/rodada', token);
    }
    await carregarTudo();
    await aplicarSituacao(situacao);
}

// iniciar = true no botão "Atualizar agora"; sem isso só busca o que já foi lido.
async function sincronizarRotina(iniciar = false) {
    if (rotina.ocupada) return;
    rotina.ocupada = true;
    $('atualizarTudoBtn').disabled = true;
    try {
        const token = await tokenDoAdmin();
        if (!token) return;
        await carregarTudo();
        let situacao = await consultarServidor(token);
        if (iniciar && !situacao.andamento) {
            await chamarServidor('/carteira/rodada', token, { method: 'POST' });
            situacao = await chamarServidor('/carteira/rodada', token);
        }
        await acompanharRodada(token, situacao);
    } catch (e) {
        statusDaRotina(`Atualização automática: ${e.message}`, true);
    } finally {
        rotina.ocupada = false;
        $('atualizarTudoBtn').disabled = false;
    }
}

$('atualizarTudoBtn').addEventListener('click', () => sincronizarRotina(true));
$('rotinaGravarBtn').addEventListener('click', async () => {
    if (!rotina.pendente) return;
    $('rotinaGravarBtn').disabled = true;
    mostrarErro('');
    const { mudancas, rodada } = rotina.pendente;
    if (await gravarMudancas(mudancas, rodada)) {
        rotina.pendente = null;
        $('rotinaBox').style.display = 'none';
        await carregarTudo();
        mostrarAviso('Atualização gravada. As próximas são gravadas sozinhas.');
    }
    $('rotinaGravarBtn').disabled = false;
});
sincronizarRotina();
