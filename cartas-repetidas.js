// Uma cota só pode ter um anúncio, aberto ou vendido. Usado pelo admin e pela
// carteira; o banco garante o mesmo em supabase/cartas-sem-repetidas.sql.

(function () {
  // "009016" e "9016", "1198" e "1198-00" são o mesmo número.
  const numeroDe = (texto) => Number(String(texto ?? '').split('-')[0].replace(/\D/g, '')) || 0;
  const administradoraDe = (carta) => String(carta.administradora ?? '').trim().toUpperCase();
  const temGrupoECota = (carta) => numeroDe(carta.grupo) > 0 && numeroDe(carta.cota) > 0;

  // idAtual é o anúncio que está sendo editado.
  function cartaRepetida(cartas, nova, idAtual = null) {
    if (!temGrupoECota(nova)) return null;
    return cartas.find((c) => String(c.id) !== String(idAtual)
      && administradoraDe(c) === administradoraDe(nova)
      && numeroDe(c.grupo) === numeroDe(nova.grupo) && numeroDe(c.cota) === numeroDe(nova.cota)) || null;
  }

  function avisoDeRepetida(carta) {
    const numero = `nº ${carta.numero_sequencial ?? carta.id}`;
    return carta.vendida_em
      ? `Esta cota já foi vendida (${numero}). Para anunciar de novo, desfaça a venda no admin.`
      : `Esta cota já está anunciada (${numero}). Edite o anúncio que já existe.`;
  }

  const exportados = { cartaRepetida, avisoDeRepetida, temGrupoECota };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportados;
  else Object.assign(window, exportados);
})();
