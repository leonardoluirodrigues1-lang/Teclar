// testar-auth.mjs
// Teste de fumaça das quatro rotas de /auth, feito por HTTP (fetch) contra
// o back rodando, sem navegador. Cobre:
//   POST /auth/cadastro — 200 com token e usuário no formato do login, nome
//     e e-mail normalizados, sem campanhaAtiva; a conta nova entra pelo
//     login; e-mail repetido 409 EMAIL_EM_USO; senha, e-mail e nome fora
//     da regra 400 DADOS_INVALIDOS.
//   GET /auth/eu — o GuardaDoToken: sem token, token que não é JWT,
//     assinatura errada, token vencido e conta inexistente dão 401
//     TOKEN_INVALIDO; token de conta e de aluno devolvem exatamente o
//     `usuario` do login de cada um.
//   POST /auth/logout — 204 sem corpo, com e sem token.
//   Senhas erradas no login: 5 no mesmo minuto, para o mesmo e-mail, e a
//     6ª tentativa dá 429 MUITAS_TENTATIVAS, até com a senha certa; outro
//     e-mail do mesmo IP entra; login certo zera a contagem e não gasta
//     tentativa. As outras rotas ficam no limite geral (X-RateLimit-Limit: 1000).
//   POST /auth/aluno — o aluno entra só com o código de acesso da matrícula:
//     primeiro acesso muda o estado, código trocado pelo professor deixa de
//     valer, 20 códigos errados por IP dão 429, turma arquivada 403. As
//     rotas da entrada antiga (senha do aluno) não existem mais.
//   Helmet: cabeçalhos de segurança na API e o Swagger (/api/docs) ainda
//     servindo a página e os arquivos dela.
//   JWT_SEGREDO: sem ele no ambiente, o back não sobe.
//
// Como rodar (em back/):
//   1. npm run seed                          (dados de teste: prof@teclar.dev, K7M2QX...)
//   2. npm run build && npm run start:prod   (em outro terminal)
//   3. npm run test:auth
//
// O caso do 429 bloqueia por 1 minuto só a conta criada aqui e um IP de
// documentação (X-Forwarded-For), que nenhum outro script usa.
//
// Usa o JWT_SEGREDO do back/.env para forjar os tokens vencido e de conta
// inexistente — por isso roda aqui, ao lado do back, e não no front.
//
// Grava no banco: cada execução cria uma conta teste-<horário>@teclar.dev.
// O npm run seed apaga todas.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { codigoDoSeed } from './codigo-do-seed.mjs';
import './limpar-no-fim.mjs'; // apaga as contas teste-/solo- no fim
import { spawnSync } from 'node:child_process';
import { JwtService } from '@nestjs/jwt';

const URL = 'http://localhost:3000/api/auth';

// Faz a requisição e devolve status, corpo já lido como JSON e o texto
// cru (o texto é o que prova que o 204 veio vazio).
// headers vai junto para os casos do limite e do helmet.
async function chamar(metodo, rota, corpo, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const opcoes = { method: metodo, headers };
  // GET não pode levar body (o fetch recusa), então só põe quando há corpo.
  if (corpo) {
    opcoes.body = JSON.stringify(corpo);
  }
  const resposta = await fetch(URL + rota, opcoes);
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null, texto, headers: resposta.headers };
}

// Para no primeiro caso que falhar, com o nome dele.
function confere(nome, condicao) {
  assert.ok(condicao, nome);
  console.log('ok -', nome);
}

// Token assinado com o segredo do back, com o conteúdo que o caso precisa.
function tokenForjado(conteudo) {
  return new JwtService({ secret: process.env.JWT_SEGREDO }).sign(conteudo);
}

// E-mail novo a cada execução: o teste roda de novo sem bater no 409.
const email = `teste-${Date.now()}@teclar.dev`;

// ============================================================================
// POST /auth/cadastro
// ============================================================================

// Nome com espaços sobrando e e-mail em maiúscula com espaço nas pontas:
// o back tem de gravar os dois normalizados.
let r = await chamar('POST', '/cadastro', {
  nome: '  Teste  Silva ',
  email: ` ${email.toUpperCase()} `,
  senha: 'abc12345',
});
confere('cadastro: 200', r.status === 200);
confere('cadastro: devolve token', typeof r.corpo.token === 'string');
confere(
  'cadastro: usuario no formato do login, normalizado e sem campanhaAtiva',
  r.corpo.usuario.tipo === 'conta' &&
    r.corpo.usuario.email === email &&
    r.corpo.usuario.nome === 'Teste Silva' &&
    !('campanhaAtiva' in r.corpo.usuario),
);
const tokenDoCadastro = r.corpo.token;

r = await chamar('POST', '/login', { email, senha: 'abc12345' });
confere('cadastro: a conta nova entra pelo login', r.status === 200);

r = await chamar('POST', '/cadastro', { nome: 'Outro', email, senha: 'abc12345' });
confere('cadastro: e-mail repetido 409 EMAIL_EM_USO', r.status === 409 && r.corpo.codigo === 'EMAIL_EM_USO');

// Cada senha quebra uma parte da regra de conta.
for (const senha of [' abc12345', 'abc12345 ', 'abc123', 'abcdefgh', '12345678', '']) {
  r = await chamar('POST', '/cadastro', { nome: 'X Y', email: `outro-${Date.now()}@teclar.dev`, senha });
  confere(
    `cadastro: senha ${JSON.stringify(senha)} 400 (${r.corpo?.mensagem})`,
    r.status === 400 && r.corpo.codigo === 'DADOS_INVALIDOS',
  );
}

r = await chamar('POST', '/cadastro', { nome: 'X Y', email: 'sem-arroba', senha: 'abc12345' });
confere('cadastro: e-mail inválido 400', r.status === 400 && r.corpo.codigo === 'DADOS_INVALIDOS');

r = await chamar('POST', '/cadastro', { nome: 'X', email: `x-${Date.now()}@teclar.dev`, senha: 'abc12345' });
confere('cadastro: nome de 1 caractere 400', r.status === 400 && r.corpo.codigo === 'DADOS_INVALIDOS');

// ============================================================================
// GET /auth/eu (o GuardaDoToken)
// ============================================================================

function ehTokenInvalido(resposta) {
  return resposta.status === 401 && resposta.corpo.codigo === 'TOKEN_INVALIDO';
}

r = await chamar('GET', '/eu');
confere('eu: sem token 401 TOKEN_INVALIDO', ehTokenInvalido(r));

r = await chamar('GET', '/eu', null, 'lixo.que.nao-e-jwt');
confere('eu: token que não é JWT 401', ehTokenInvalido(r));

r = await chamar('GET', '/eu', null, new JwtService({ secret: 'segredo-errado' }).sign({ sub: 'u-2', tipo: 'conta' }));
confere('eu: assinatura errada 401', ehTokenInvalido(r));

// exp no passado: venceu há um minuto.
r = await chamar('GET', '/eu', null, tokenForjado({ sub: 'u-2', tipo: 'conta', exp: Math.floor(Date.now() / 1000) - 60 }));
confere('eu: token vencido 401', ehTokenInvalido(r));

r = await chamar('GET', '/eu', null, tokenForjado({ sub: 'nao-existe', tipo: 'conta' }));
confere('eu: token válido de conta inexistente 401', ehTokenInvalido(r));

r = await chamar('GET', '/eu', null, tokenDoCadastro);
confere('eu: token do cadastro devolve a conta nova', r.status === 200 && r.corpo.email === email);

// O /eu tem de devolver EXATAMENTE o usuario que o login devolveu.
const loginConta = await chamar('POST', '/login', { email: 'prof@teclar.dev', senha: 'senha123' });
r = await chamar('GET', '/eu', null, loginConta.corpo.token);
confere(
  'eu: token de conta = usuario do login (com campanhaAtiva)',
  r.status === 200 && JSON.stringify(r.corpo) === JSON.stringify(loginConta.corpo.usuario),
);

const loginAluno = await chamar('POST', '/aluno', { codigo: await codigoDoSeed('turma-1', 'al-43-t1') });
confere('eu: login do aluno de teste', loginAluno.status === 200);
r = await chamar('GET', '/eu', null, loginAluno.corpo.token);
confere(
  'eu: token de aluno = usuario do login (com turmas)',
  r.status === 200 && JSON.stringify(r.corpo) === JSON.stringify(loginAluno.corpo.usuario),
);

// ============================================================================
// POST /auth/logout
// ============================================================================

r = await chamar('POST', '/logout');
confere('logout: sem token 204 sem corpo', r.status === 204 && r.texto === '');

r = await chamar('POST', '/logout', null, loginConta.corpo.token);
confere('logout: com token 204 sem corpo', r.status === 204 && r.texto === '');

// ============================================================================
// Senhas erradas no login (tentativas-de-login.ts) e limite geral
// ============================================================================

// O contador é por IP + quem tenta entrar, e só a senha errada conta.
async function errarSenha(vezes, corpo, nome) {
  for (let tentativa = 1; tentativa <= vezes; tentativa++) {
    const resposta = await chamar('POST', '/login', corpo);
    confere(`login (${nome}): ${tentativa}ª senha errada 401 CREDENCIAIS`, resposta.status === 401 && resposta.corpo.codigo === 'CREDENCIAIS');
  }
}

// Conta: a criada no começo deste script (senha abc12345), que nenhum
// outro script usa.
await errarSenha(5, { email, senha: 'errada123' }, 'conta');
r = await chamar('POST', '/login', { email: ` ${email.toUpperCase()} `, senha: 'abc12345' });
confere(
  `login (conta): 6ª tentativa, mesmo com a senha certa e o e-mail escrito de outro jeito, 429 MUITAS_TENTATIVAS (${r.corpo?.mensagem})`,
  r.status === 429 && r.corpo.codigo === 'MUITAS_TENTATIVAS' && typeof r.corpo.mensagem === 'string',
);

r = await chamar('POST', '/login', { email: 'prof@teclar.dev', senha: 'senha123' });
confere('login (conta): outro e-mail do mesmo IP, logo depois, entra (200)', r.status === 200);

// Login certo zera: 4 erradas + 1 certa, e mais 4 erradas não bloqueiam
// (sem zerar, seriam 8 falhas no minuto).
await errarSenha(4, { email: 'leo@teclar.dev', senha: 'errada123' }, 'zerar');
r = await chamar('POST', '/login', { email: 'leo@teclar.dev', senha: 'senha123' });
confere('login (zerar): 4 erradas + a certa 200', r.status === 200);
await errarSenha(4, { email: 'leo@teclar.dev', senha: 'errada123' }, 'zerar de novo');
r = await chamar('POST', '/login', { email: 'leo@teclar.dev', senha: 'senha123' });
confere('login (zerar): depois de mais 4 erradas, a certa ainda entra (200)', r.status === 200);

// Login certo não gasta tentativa: o professor que entra e sai várias vezes.
const status = [];
for (let vez = 1; vez <= 10; vez++) {
  status.push((await chamar('POST', '/login', { email: 'prof@teclar.dev', senha: 'senha123' })).status);
}
confere(`login: 10 logins certos seguidos na mesma conta, todos 200 (${status.join(' ')})`, status.every((s) => s === 200));

// As outras rotas ficam no limite geral do @nestjs/throttler, por IP.
r = await chamar('POST', '/logout');
confere('limite geral: 1000/min por IP (X-RateLimit-Limit)', r.status === 204 && r.headers.get('x-ratelimit-limit') === '1000');

// ============================================================================
// Entrada do aluno: POST /auth/aluno { codigo }
// ============================================================================

// A turma é da conta teste- criada acima: o limpar-testes a leva junto, com
// os alunos importados nela.
async function naApi(metodo, rota, corpo, token) {
  const resposta = await fetch(`http://localhost:3000/api${rota}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
}
r = await naApi('POST', '/turmas', { nome: `Teste entrada ${Date.now()}`, semestre: 1 }, tokenDoCadastro);
confere('entrada: turma de teste criada', r.status === 200);
const turmaDaEntrada = r.corpo;
r = await naApi('POST', `/turmas/${turmaDaEntrada.id}/alunos/importar`, { nomes: ['Zeca Teste', 'Lia Teste'] }, tokenDoCadastro);
confere('entrada: Zeca e Lia importados, cada um com o seu código', r.status === 200 && r.corpo.adicionados.length === 2);
const [zeca, lia] = r.corpo.adicionados;
confere('entrada: os dois códigos são diferentes, de 8 caracteres', zeca.codigo !== lia.codigo && /^[A-Z2-9]{8}$/.test(zeca.codigo));
const entrarComCodigo = (codigo) => chamar('POST', '/aluno', { codigo });
const alunosDaEntrada = async () => (await naApi('GET', `/turmas/${turmaDaEntrada.id}/alunos`, null, tokenDoCadastro)).corpo;

confere('antes de entrar: Zeca "Aguardando primeiro acesso"', (await alunosDaEntrada()).find((a) => a.id === zeca.id).aguardandoPrimeiroAcesso === true);
r = await entrarComCodigo(zeca.codigo);
confere(
  'código do Zeca: 200, token e usuario do Zeca na turma certa',
  r.status === 200 && typeof r.corpo.token === 'string' && r.corpo.usuario.tipo === 'aluno' &&
    r.corpo.usuario.id === zeca.id && r.corpo.usuario.nome === 'Zeca Teste' && r.corpo.usuario.turmas[0].id === turmaDaEntrada.id &&
    r.corpo.usuario.turmas[0].codigo === turmaDaEntrada.codigo,
);
const tokenDoZeca = r.corpo.token;
r = await chamar('GET', '/eu', null, tokenDoZeca);
confere('código do Zeca: o token abre /auth/eu', r.status === 200 && r.corpo.id === zeca.id);
const depois = await alunosDaEntrada();
confere(
  'primeiro acesso: o Zeca sai de "Aguardando", a Lia continua',
  depois.find((a) => a.id === zeca.id).aguardandoPrimeiroAcesso === false && depois.find((a) => a.id === lia.id).aguardandoPrimeiroAcesso === true,
);
r = await entrarComCodigo(`  ${zeca.codigo.slice(0, 4).toLowerCase()}-${zeca.codigo.slice(4)} `);
confere('o mesmo código de novo, minúsculo, com hífen e espaços: 200 (reutilizável)', r.status === 200 && r.corpo.usuario.id === zeca.id);
r = await entrarComCodigo(lia.codigo);
confere('o código da Lia abre a matrícula da Lia', r.status === 200 && r.corpo.usuario.id === lia.id);
const tokenDaLia = r.corpo.token;

r = await entrarComCodigo('ZZZZZZZZ');
confere('código inexistente: 401 CREDENCIAIS', r.status === 401 && r.corpo.codigo === 'CREDENCIAIS');
r = await entrarComCodigo('');
confere('código vazio: 401 CREDENCIAIS', r.status === 401 && r.corpo.codigo === 'CREDENCIAIS');

// O professor troca o código do Zeca: o anterior deixa de valer.
r = await naApi('POST', `/turmas/${turmaDaEntrada.id}/alunos/${zeca.id}/codigo`, null, tokenDoCadastro);
confere('novo código: 200 com outro código', r.status === 200 && /^[A-Z2-9]{8}$/.test(r.corpo.codigo) && r.corpo.codigo !== zeca.codigo);
const codigoNovoDoZeca = r.corpo.codigo;
r = await entrarComCodigo(zeca.codigo);
confere('novo código: o anterior 401', r.status === 401);
r = await entrarComCodigo(codigoNovoDoZeca);
confere('novo código: entra na mesma matrícula', r.status === 200 && r.corpo.usuario.id === zeca.id);
r = await naApi('POST', `/turmas/${turmaDaEntrada.id}/alunos/${zeca.id}/codigo`, null, loginConta.corpo.token);
confere('novo código: professor de outra turma 404', r.status === 404);

// A entrada antiga não existe mais.
r = await chamar('POST', '/login', { codigo: turmaDaEntrada.codigo, nome: 'Zeca Teste', senha: 'zeca2026' });
confere('POST /auth/login com código, nome e senha: 401 (o aluno não entra mais por aqui)', r.status === 401);
r = await chamar('GET', `/turmas/${turmaDaEntrada.codigo}`);
confere('GET /auth/turmas/:codigo não existe mais (404)', r.status === 404);
r = await naApi('POST', '/aluno/senha', { novaSenha: 'gato2015' }, tokenDaLia);
confere('POST /aluno/senha não existe mais (404)', r.status === 404);
r = await naApi('PUT', '/aluno/senha', { senhaAtual: 'x', novaSenha: 'gato2015' }, tokenDaLia);
confere('PUT /aluno/senha não existe mais (404)', r.status === 404);
// Token de aluno de antes do código de acesso (sem a turma): 401, entra de novo.
r = await chamar('GET', '/eu', null, tokenForjado({ sub: lia.id, tipo: 'aluno' }));
confere('token de aluno sem turma (antigo): 401 TOKEN_INVALIDO', ehTokenInvalido(r));

// Códigos errados: limite por IP (20 por minuto). Um IP de documentação
// (X-Forwarded-For, o back confia no primeiro proxy) para o bloqueio não
// pegar os outros casos nem as outras suítes, que saem todas de localhost.
const ipDoTeste = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
const deOutroIp = (codigo, ip = ipDoTeste) =>
  fetch('http://localhost:3000/api/auth/aluno', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ codigo }),
  }).then(async (resposta) => ({ status: resposta.status, corpo: await resposta.json().catch(() => null) }));
const errados = [];
for (let vez = 0; vez < 20; vez++) errados.push((await deOutroIp(`ZZZZ${String(vez).padStart(4, '0')}`)).status);
confere('códigos: até 20 errados no minuto, 401', errados.every((status) => status === 401));
r = await deOutroIp(lia.codigo);
confere(
  'códigos: depois de 20 errados, 429 MUITAS_TENTATIVAS até com o código certo, com a frase dos códigos',
  r.status === 429 && r.corpo.codigo === 'MUITAS_TENTATIVAS' && r.corpo.mensagem === 'Muitos códigos errados seguidos. Espere um minuto e tente de novo.',
);
r = await deOutroIp(lia.codigo, `198.51.100.${Math.floor(Math.random() * 200) + 20}`);
confere('códigos: outro IP não é afetado', r.status === 200);

// ============================================================================
// Configurações > Conta: PATCH /conta e POST /conta/senha
// ============================================================================

r = await naApi('PATCH', '/conta', { nome: '  Conta   Renomeada ' }, tokenDoCadastro);
confere('PATCH /conta: 200 com o nome aparado, como no cadastro', r.status === 200 && r.corpo.nome === 'Conta Renomeada' && r.corpo.email === email);
r = await chamar('GET', '/eu', null, tokenDoCadastro);
confere('PATCH /conta: o /auth/eu já traz o nome novo', r.corpo.nome === 'Conta Renomeada');
r = await naApi('PATCH', '/conta', { nome: 'X' }, tokenDoCadastro);
confere('PATCH /conta: nome curto 400 DADOS_INVALIDOS', r.status === 400 && r.corpo.codigo === 'DADOS_INVALIDOS');

r = await naApi('POST', '/conta/senha', { senhaAtual: 'errada123', novaSenha: 'nova12345' }, tokenDoCadastro);
confere('POST /conta/senha: senha atual errada 400 SENHA_ATUAL_INCORRETA (não 401, que derrubaria a sessão)', r.status === 400 && r.corpo.codigo === 'SENHA_ATUAL_INCORRETA');
r = await naApi('POST', '/conta/senha', { senhaAtual: 'abc12345', novaSenha: 'curta1' }, tokenDoCadastro);
confere('POST /conta/senha: nova fora da regra da conta 400 DADOS_INVALIDOS', r.status === 400 && r.corpo.codigo === 'DADOS_INVALIDOS');
r = await naApi('POST', '/conta/senha', { senhaAtual: 'abc12345', novaSenha: 'nova12345' }, tokenDoCadastro);
confere('POST /conta/senha: 204', r.status === 204);
// O login desta conta está no 429 do teste acima: quem prova a senha nova é
// a próxima troca, que a usa como senha atual.
r = await naApi('POST', '/conta/senha', { senhaAtual: 'nova12345', novaSenha: 'abc12345' }, tokenDoCadastro);
confere('POST /conta/senha: a senha nova vale como atual (e volta a abc12345)', r.status === 204);

r = await naApi('PATCH', '/conta', { nome: 'Lia Outra' }, tokenDaLia);
confere('PATCH /conta com token de aluno: 403 TIPO_INVALIDO', r.status === 403 && r.corpo.codigo === 'TIPO_INVALIDO');

// Turma arquivada: a sessão aberta cai (401) e o código dá 403.
r = await naApi('PATCH', `/turmas/${turmaDaEntrada.id}`, { ativa: false }, tokenDoCadastro);
confere('arquivada: turma de teste arquivada', r.status === 200);
r = await chamar('GET', '/eu', null, tokenDaLia);
confere('arquivada: o token da Lia deixa de valer (401)', ehTokenInvalido(r));
r = await entrarComCodigo(lia.codigo);
confere('arquivada: o código dá 403 CONTA_INATIVA', r.status === 403 && r.corpo.codigo === 'CONTA_INATIVA');

// ============================================================================
// Helmet (cabeçalhos de segurança)
// ============================================================================

confere('helmet: X-Content-Type-Options nosniff', r.headers.get('x-content-type-options') === 'nosniff');
confere('helmet: Content-Security-Policy presente', r.headers.has('content-security-policy'));
confere('helmet: sem X-Powered-By (não anuncia o Express)', !r.headers.has('x-powered-by'));
// O back é só HTTP: o upgrade-insecure-requests quebraria o Swagger aberto pelo IP da rede.
confere(
  'helmet: CSP sem upgrade-insecure-requests',
  !r.headers.get('content-security-policy').includes('upgrade-insecure-requests'),
);

// O Swagger só funciona se a página e os scripts dela vierem do próprio
// back (o CSP só libera script-src 'self').
const docs = await fetch('http://localhost:3000/api/docs');
const htmlDocs = await docs.text();
confere('swagger: /api/docs 200 com CSP', docs.status === 200 && docs.headers.has('content-security-policy'));
confere('swagger: nenhum <script> inline (o CSP barraria)', !/<script>/.test(htmlDocs));
for (const arquivo of ['swagger-ui.css', 'swagger-ui-bundle.js', 'swagger-ui-standalone-preset.js', 'swagger-ui-init.js']) {
  const resposta = await fetch(`http://localhost:3000/api/docs/${arquivo}`);
  confere(`swagger: ${arquivo} 200`, resposta.status === 200);
}

// ============================================================================
// JWT_SEGREDO obrigatório
// ============================================================================

// Sobe outro back com JWT_SEGREDO vazio (o dotenv não sobrescreve o que já
// está no ambiente). Tem de cair na montagem do AutenticacaoModule, antes
// de abrir a porta — por isso confere a mensagem, e não só o código de
// saída (um EADDRINUSE na porta 3000 também sairia com erro).
const semSegredo = spawnSync(process.execPath, ['dist/main.js'], {
  env: { ...process.env, JWT_SECRET: '', JWT_SEGREDO: '' },
  encoding: 'utf8',
  timeout: 30_000,
});
confere(
  'jwt: sem JWT_SECRET o back não sobe',
  semSegredo.status !== 0 && (semSegredo.stdout + semSegredo.stderr).includes('JWT_SECRET não definido'),
);

console.log(`\nTudo certo. Conta de teste criada: ${email}`);
