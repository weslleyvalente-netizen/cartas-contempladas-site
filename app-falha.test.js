const fs = require('fs');
const path = require('path');

describe('site sem conseguir carregar o banco', () => {
  const codigo = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  it('não tem cartas fictícias', () => {
    expect(codigo).not.toMatch(/MOCK_DATA|processarDados/);
  });
  it('avisa e oferece tentar de novo', () => {
    expect(codigo).toContain('Não foi possível carregar as cartas');
    expect(codigo).toContain('onclick="carregarCartas()"');
  });
});
