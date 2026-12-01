// testar-alunos.mjs
// Teste de fumaça das cinco rotas de /turmas/:turmaId/alunos, feito por
// HTTP (fetch) contra o back rodando, sem navegador. Cobre:
//   GET    .../alunos — ordem alfabética, agregados do back (null para quem
//     nunca treinou), "Aguardando primeiro acesso", o código nunca sai.
//   POST   .../alunos/importar — as três listas; cada nome novo com o seu
//     código (no banco só o SHA-256); repetido na lista e já na turma
//     comparados sem maiúscula nem acento; reimportar preserva matrícula e
//     código; importação parcial; 400.
//   POST   .../alunos/:alunoId/codigo — emitir o primeiro código (aluno de
//     antes do código de acesso) e trocar: o anterior deixa de entrar, o
//     histórico fica; o mesmo nome em duas turmas são dois códigos.
//   DELETE .../alunos/:alunoId — as sessões dele somem junto (CASCADE,
//     conferido no banco) e o código dele para de funcionar.
//   GET    .../alunos/:alunoId/desempenho — sessões e médias batendo.
//   E, em todas: sem token 401, token de aluno 403 TIPO_INVALIDO, turma de
//   outro professor ou aluno de outra turma 404 NAO_ENCONTRADO.
//
// Como rodar (em back/):
//   1. npm run seed                          (dados de teste: prof@teclar.dev, K7M2QX...)
//   2. npm run build && npm run start:prod   (em outro terminal)
//   3. npm run test:alunos
//
// Só lê as turmas do seed: importa, emite código e remove numa turma que ele mesmo
// cria. Grava no banco direto (pelo BancoService do dist/) uma sessão,
// porque ainda não há rota de sessão do mundo Escola — é ela que prova o
// CASCADE do DELETE. Cada execução cria uma turma "Teste alunos <horário>";
// o npm run seed apaga.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { codigoDoSeed } from './codigo-do-seed.mjs';
import './limpar-no-fim.mjs'; // apaga as contas teste-/solo- no fim
import { createHash, randomUUID } from 'node:crypto';
import { BancoService } from '../dist/banco/banco.service.js';

const URL = 'http://localhost:3000/api';

// Faz a requisição e devolve status, corpo já lido como JSON e o texto cru
// (o texto é o que prova que o 204 veio vazio).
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
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null, texto };
}

// Para no primeiro caso que falhar, com o nome dele.
function confere(nome, condicao) {
  assert.ok(condicao, nome);
  console.log('ok -', nome);
}

function ehErro(resposta, status, codigo) {
  return resposta.status === status && resposta.corpo?.codigo === codigo;
}

function ehVazio204(resposta) {
  return resposta.status === 204 && resposta.texto === '';
}

// Conta entra por e-mail (POST /auth/login); aluno, só com o código de acesso (POST /auth/aluno).
async function entrar(credenciais) {
  const r = await chamar('POST', credenciais.email ? '/auth/login' : '/auth/aluno', credenciais);
  assert.equal(r.status, 200, `login de ${JSON.stringify(credenciais)}`);
  return r.corpo.token;
}

const banco = new BancoService();
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

const prof = await entrar({ email: 'prof@teclar.dev', senha: 'senha123' });
const codigoDaAnaT1 = await codigoDoSeed('turma-1', 'al-43-t1');
const aluno = await entrar({ codigo: codigoDaAnaT1 });

// A turma do teste, do professor u-2.
let r = await chamar('POST', '/turmas', { nome: `Teste alunos ${Date.now()}`, semestre: 1 }, prof);
confere('preparo: turma de teste criada', r.status === 200);
const turma = r.corpo;

// ============================================================================
// Sem token (401) e token de aluno (403), em todas as rotas
// ============================================================================

const CINCO_ROTAS = [
  ['GET', '/turmas/turma-1/alunos'],
  ['POST', '/turmas/turma-1/alunos', { nome: 'Intruso' }],
  ['POST', '/turmas/turma-1/alunos/importar', { nomes: ['Intruso'] }],
  ['DELETE', '/turmas/turma-1/alunos/al-44'],
  ['POST', '/turmas/turma-1/alunos/al-44/codigo'],
  ['GET', '/turmas/turma-1/alunos/al-44/desempenho'],
];

for (const [metodo, rota, corpo] of CINCO_ROTAS) {
  r = await chamar(metodo, rota, corpo);
  confere(`${metodo} ${rota}: sem token 401 TOKEN_INVALIDO`, ehErro(r, 401, 'TOKEN_INVALIDO'));
  r = await chamar(metodo, rota, corpo, aluno);
  confere(`${metodo} ${rota}: token de aluno 403 TIPO_INVALIDO`, ehErro(r, 403, 'TIPO_INVALIDO'));
}

// ============================================================================
// POST .../importar
// ============================================================================

const importar = (nomes, corpoExtra = {}) =>
  chamar('POST', `/turmas/${turma.id}/alunos/importar`, { nomes, ...corpoExtra }, prof);

r = await importar(['Ana Pires', '  Bruno   Sato ', 'ana  pires', 'ÁNA PÍRES', '', 'X', 123, 'Carla Nunes']);
confere('importar: 200', r.status === 200);
const primeira = r.corpo;
confere(
  'importar: adicionados são os três nomes bons, normalizados',
  JSON.stringify(primeira.adicionados.map((a) => a.nome)) === JSON.stringify(['Ana Pires', 'Bruno Sato', 'Carla Nunes']),
);
confere(
  'importar: aluno novo "Aguardando primeiro acesso", com código e sem agregados (null, não 0)',
  primeira.adicionados.every(
    (a) =>
      a.aguardandoPrimeiroAcesso === true &&
      a.temCodigo === true &&
      /^[A-Z2-9]{8}$/.test(a.codigo) &&
      a.totalSessoes === 0 &&
      a.wpmMedio === null &&
      a.precisaoMedia === null &&
      a.ultimaAtividade === null &&
      /^\d{4}-\d{2}-\d{2}$/.test(a.entrouEm),
  ),
);
confere('importar: nada em jaEstavam na turma vazia', primeira.jaEstavam.length === 0);
const motivos = Object.fromEntries(primeira.falhas.map((f) => [f.nome, f.motivo]));
confere(
  'importar: repetido na lista sem maiúscula nem acento cai em falhas',
  motivos['ana  pires'] === 'Nome repetido na lista.' && motivos['ÁNA PÍRES'] === 'Nome repetido na lista.',
);
confere('importar: vazio, curto e não-texto caem em falhas', motivos[''] === 'Nome vazio.' && 'X' in motivos && '123' in motivos);
confere('importar: 5 falhas no total', primeira.falhas.length === 5);

const [ana, bruno, carla] = primeira.adicionados;
const nasLinhas = await banco.alunosturmas.findMany({ where: { ClassID: turma.id } });
confere(
  'importar: no banco, só o SHA-256 do código, o professor responsável, a data da matrícula e PrimeiroAcesso NULL',
  nasLinhas.length === 3 &&
    nasLinhas.every((linha) => {
      const doResultado = primeira.adicionados.find((a) => a.id === linha.AlunoID);
      return linha.TokenHash === sha256(doResultado.codigo) && linha.ProfessorID === 'u-2' && linha.DataMatricula !== null && linha.PrimeiroAcesso === null;
    }),
);
confere('importar: códigos diferentes para cada aluno', new Set(primeira.adicionados.map((a) => a.codigo)).size === 3);

// Já na turma: a comparação ignora maiúscula e acento, e devolve o nome
// como está gravado.
r = await importar(['ANA PIRES', 'brúno sato', 'Débora Lima']);
confere(
  'importar de novo: já na turma vai para jaEstavam, na forma gravada',
  r.status === 200 && JSON.stringify(r.corpo.jaEstavam) === JSON.stringify(['Ana Pires', 'Bruno Sato']),
);
confere('importar de novo: só o nome novo é adicionado', r.corpo.adicionados.length === 1 && r.corpo.adicionados[0].nome === 'Débora Lima');
const debora = r.corpo.adicionados[0];
const depoisDeReimportar = await banco.alunosturmas.findMany({ where: { ClassID: turma.id, AlunoID: { in: [ana.id, bruno.id] } } });
confere(
  'importar de novo: a matrícula e o código de quem já estava ficam iguais',
  depoisDeReimportar.length === 2 && depoisDeReimportar.every((linha) => linha.TokenHash === sha256(primeira.adicionados.find((a) => a.id === linha.AlunoID).codigo)),
);

r = await importar('Ana Pires');
confere('importar: nomes que não é lista 400', ehErro(r, 400, 'DADOS_INVALIDOS'));
r = await importar(Array.from({ length: 501 }, (_, i) => `Aluno ${i}`));
confere('importar: 501 nomes 400', ehErro(r, 400, 'DADOS_INVALIDOS'));
r = await importar(['Eva Souza'], { professorId: 'u-2' });
confere('importar: professorId no corpo 400', ehErro(r, 400, 'DADOS_INVALIDOS'));
confere('importar: nada gravado nos 400', (await banco.alunosturmas.count({ where: { ClassID: turma.id } })) === 4);

// ============================================================================
// GET .../alunos
// ============================================================================

r = await chamar('GET', `/turmas/${turma.id}/alunos`, null, prof);
confere(
  'listar: 200, ordem alfabética',
  r.status === 200 &&
    JSON.stringify(r.corpo.map((a) => a.nome)) === JSON.stringify(['Ana Pires', 'Bruno Sato', 'Carla Nunes', 'Débora Lima']),
);
confere(
  'listar: o professor responsável vê o código de cada aluno, o mesmo da importação',
  r.corpo.every((a) => a.codigo === [...primeira.adicionados, debora].find((x) => x.id === a.id).codigo),
);
confere('listar: hash, cifrado e senha nunca saem', r.corpo.every((a) => !('tokenHash' in a) && !('TokenHash' in a) && !('TokenCifrado' in a) && !('tokenCifrado' in a) && !('senha' in a) && !('SenhaHash' in a)));
confere(
  'listar: no banco o código só fica cifrado (nem em texto, nem igual entre linhas)',
  (await banco.alunosturmas.findMany({ where: { ClassID: turma.id } })).every(
    (linha) => typeof linha.TokenCifrado === 'string' && !linha.TokenCifrado.includes(primeira.adicionados.concat(debora).find((x) => x.id === linha.AlunoID).codigo),
  ),
);

r = await chamar('GET', '/turmas/turma-1/alunos', null, prof);
const anaDoSeed = r.corpo.find((a) => a.id === 'al-43-t1');
confere(
  'listar turma-1: agregados prontos para quem treinou',
  anaDoSeed.totalSessoes > 0 && Number.isInteger(anaDoSeed.wpmMedio) && !Number.isNaN(Date.parse(anaDoSeed.ultimaAtividade)),
);
const davi = r.corpo.find((a) => a.id === 'al-45');
confere('listar turma-1: Davi Moreira "Aguardando primeiro acesso", com código', davi?.aguardandoPrimeiroAcesso === true && davi.temCodigo === true);
confere('listar turma-1: a Ana do seed já entrou', anaDoSeed.aguardandoPrimeiroAcesso === false);

// ============================================================================
// GET .../desempenho
// ============================================================================

r = await chamar('GET', '/turmas/turma-1/alunos/al-43-t1/desempenho', null, prof);
const desempenho = r.corpo;
const concluidas = desempenho.sessoes.filter((s) => s.concluida);
const mediaEsperada = Math.round(concluidas.reduce((t, s) => t + s.wpm, 0) / concluidas.length);
confere('desempenho: 200, totalSessoes = sessões da lista', r.status === 200 && desempenho.totalSessoes === desempenho.sessoes.length);
confere(`desempenho: wpmMedio = média das concluídas (${mediaEsperada})`, desempenho.wpmMedio === mediaEsperada);
confere('desempenho: bate com a linha da lista', desempenho.wpmMedio === anaDoSeed.wpmMedio && desempenho.totalSessoes === anaDoSeed.totalSessoes);
confere('desempenho: sessões com números, não texto', desempenho.sessoes.every((s) => typeof s.wpm === 'number' && s.alunoId === 'al-43-t1'));

r = await chamar('GET', `/turmas/${turma.id}/alunos/${ana.id}/desempenho`, null, prof);
confere(
  'desempenho de quem nunca treinou: médias null',
  r.status === 200 && r.corpo.totalSessoes === 0 && r.corpo.wpmMedio === null && r.corpo.sessoes.length === 0,
);

// ============================================================================
// Código de acesso — com login de verdade
// ============================================================================

const entrarComCodigo = (codigo) => chamar('POST', '/auth/aluno', { codigo });
const linhaDe = async (alvo) => (await chamar('GET', `/turmas/${turma.id}/alunos`, null, prof)).corpo.find((a) => a.id === alvo.id);
const emitir = (alvo) => chamar('POST', `/turmas/${turma.id}/alunos/${alvo.id}/codigo`, null, prof);

r = await entrarComCodigo(bruno.codigo);
confere('código: o Bruno entra com o código da importação', r.status === 200 && r.corpo.usuario.id === bruno.id && r.corpo.usuario.turmas[0].id === turma.id);
confere('código: depois de entrar, a lista tira o "Aguardando"', (await linhaDe(bruno)).aguardandoPrimeiroAcesso === false);

// Uma sessão do Bruno, gravada direto no banco: o histórico que a troca de código tem de preservar.
await banco.sessionsprof.create({
  data: { ID: randomUUID(), AlunoID: bruno.id, ExerciseID: 'ex-prof-1', ClassID: turma.id, WPM: 30, Precisao: 90, Concluida: true },
});
r = await emitir(bruno);
const novoDoBruno = r.corpo.codigo;
confere('trocar: 200 com o código novo em texto', r.status === 200 && /^[A-Z2-9]{8}$/.test(novoDoBruno) && novoDoBruno !== bruno.codigo);
confere('trocar: o código anterior deixa de entrar', ehErro(await entrarComCodigo(bruno.codigo), 401, 'CREDENCIAIS'));
r = await entrarComCodigo(novoDoBruno);
confere('trocar: o novo entra na MESMA matrícula', r.status === 200 && r.corpo.usuario.id === bruno.id);
const linhaDoBruno = await linhaDe(bruno);
confere('trocar: o histórico e o estado ficam', linhaDoBruno.totalSessoes === 1 && linhaDoBruno.aguardandoPrimeiroAcesso === false);
confere('trocar: no banco só o hash do novo', (await banco.alunosturmas.findFirst({ where: { AlunoID: bruno.id } })).TokenHash === sha256(novoDoBruno));
confere('trocar: a lista mostra o código novo', linhaDoBruno.codigo === novoDoBruno);

// Matrícula emitida antes da cifra (só o hash): o código não volta, a lista manda null.
await banco.alunosturmas.update({ where: { ClassID_AlunoID: { ClassID: turma.id, AlunoID: bruno.id } }, data: { TokenCifrado: null } });
const semCifra = await linhaDe(bruno);
confere('só hash: temCodigo true e codigo null', semCifra.temCodigo === true && semCifra.codigo === null);
confere('só hash: o login continua valendo pelo hash', (await entrarComCodigo(novoDoBruno)).status === 200);

// Aluno de antes do código de acesso (TokenHash NULL): o professor emite o primeiro.
await banco.alunosturmas.update({ where: { ClassID_AlunoID: { ClassID: turma.id, AlunoID: debora.id } }, data: { TokenHash: null, TokenCifrado: null } });
confere('primeiro código: a lista mostra temCodigo false e codigo null', (await linhaDe(debora)).temCodigo === false && (await linhaDe(debora)).codigo === null);
r = await emitir(debora);
confere('primeiro código: 200', r.status === 200 && /^[A-Z2-9]{8}$/.test(r.corpo.codigo));
confere('primeiro código: a lista mostra temCodigo true e o código', (await linhaDe(debora)).temCodigo === true && (await linhaDe(debora)).codigo === r.corpo.codigo);
confere('primeiro código: entra na matrícula dela', (await entrarComCodigo(r.corpo.codigo)).corpo?.usuario?.id === debora.id);

// Ana Pires tem uma matrícula por turma: cada uma com o seu código, e trocar
// o desta turma não mexe no da turma-1.
r = await entrarComCodigo(codigoDaAnaT1);
confere('Ana: o código da turma-1 abre a matrícula da turma-1', r.status === 200 && r.corpo.usuario.id === 'al-43-t1' && r.corpo.usuario.turmas[0].id === 'turma-1');
r = await entrarComCodigo(ana.codigo);
confere('Ana: o código desta turma abre a matrícula desta turma', r.status === 200 && r.corpo.usuario.id === ana.id && r.corpo.usuario.turmas[0].id === turma.id);
await emitir(ana);
confere('Ana: trocar o desta turma não mexe no da turma-1', (await entrarComCodigo(codigoDaAnaT1)).status === 200);

// ============================================================================
// DELETE .../alunos/:alunoId — e o CASCADE nas sessões
// ============================================================================

// Uma sessão da Carla, gravada direto no banco.
await banco.sessionsprof.create({
  data: { ID: randomUUID(), AlunoID: carla.id, ExerciseID: 'ex-prof-1', ClassID: turma.id, WPM: 30, Precisao: 90 },
});
confere('remover: preparo, Carla tem 1 sessão', (await banco.sessionsprof.count({ where: { AlunoID: carla.id } })) === 1);

r = await chamar('DELETE', `/turmas/${turma.id}/alunos/${carla.id}`, null, prof);
confere('remover: 204 sem corpo', ehVazio204(r));
r = await chamar('GET', `/turmas/${turma.id}/alunos`, null, prof);
confere('remover: some da lista', !r.corpo.some((a) => a.id === carla.id));
confere('remover: as sessões dela foram junto (CASCADE)', (await banco.sessionsprof.count({ where: { AlunoID: carla.id } })) === 0);
confere('remover: o código dela não entra mais', ehErro(await entrarComCodigo(carla.codigo), 401, 'CREDENCIAIS'));
confere('remover: sem matrícula, o ID dela sai de alunos', (await banco.alunos.count({ where: { ID: carla.id } })) === 0);
r = await chamar('DELETE', `/turmas/${turma.id}/alunos/${carla.id}`, null, prof);
confere('remover: de novo 404', ehErro(r, 404, 'NAO_ENCONTRADO'));

// Importada de novo, volta como matrícula nova, com outro código e sem histórico.
r = await importar(['Carla Nunes']);
confere(
  'remover: importar de novo cria matrícula nova, com outro código',
  r.corpo.adicionados.length === 1 && r.corpo.adicionados[0].id !== carla.id && r.corpo.adicionados[0].codigo !== carla.codigo,
);

// ============================================================================
// 404: turma de outro professor (turma-5 é de u-1) e aluno de outra turma
// ============================================================================

// O hash dos dois alunos de fora antes dos 404: depois, tem de ser o mesmo.
const hashAntes = new Map(
  (await banco.alunosturmas.findMany({ where: { AlunoID: { in: ['al-44', 'al-43-t5'] } } })).map((a) => [a.AlunoID, a.TokenHash]),
);
const ROTAS_DA_TURMA_5 = [
  ['GET', '/turmas/turma-5/alunos'],
  ['POST', '/turmas/turma-5/alunos/importar', { nomes: ['Intruso'] }],
  ['POST', '/turmas/turma-5/alunos', { nome: 'Intruso' }],
  ['DELETE', '/turmas/turma-5/alunos/al-43-t5'],
  ['POST', '/turmas/turma-5/alunos/al-43-t5/codigo'],
  ['GET', '/turmas/turma-5/alunos/al-43-t5/desempenho'],
  ['GET', '/turmas/nao-existe/alunos'],
];
for (const [metodo, rota, corpo] of ROTAS_DA_TURMA_5) {
  r = await chamar(metodo, rota, corpo, prof);
  confere(`${metodo} ${rota} (outro dono): 404 NAO_ENCONTRADO`, ehErro(r, 404, 'NAO_ENCONTRADO'));
}

// al-44 é da turma-1, da MESMA conta: mesmo assim, fora da turma da URL é 404.
for (const [metodo, sufixo] of [['DELETE', ''], ['POST', '/codigo'], ['GET', '/desempenho']]) {
  r = await chamar(metodo, `/turmas/${turma.id}/alunos/al-44${sufixo}`, null, prof);
  confere(`${metodo} aluno de outra turma da mesma conta${sufixo}: 404`, ehErro(r, 404, 'NAO_ENCONTRADO'));
}

const intactos = await banco.alunosturmas.findMany({ where: { AlunoID: { in: ['al-44', 'al-43-t5'] } } });
confere(
  'os 404 não mexeram em ninguém (al-44 e al-43-t5 com o mesmo código de antes)',
  intactos.length === 2 && intactos.every((a) => a.TokenHash !== null && a.TokenHash === hashAntes.get(a.AlunoID)),
);
confere('nada foi importado na turma-5', (await banco.alunosturmas.count({ where: { ClassID: 'turma-5', Nome: 'Intruso' } })) === 0);

// Dois importar simultâneos com o mesmo nome novo: um grava, o outro cai em
// jaEstavam (pela consulta ou pelo UNIQUE, que desfaz a transação). Em
// nenhum caso sobra um ID em alunos sem matrícula.
const [corrida1, corrida2] = await Promise.all([importar(['Zeca Lima']), importar(['Zeca Lima'])]);
confere(
  'importar simultâneo: um adiciona, o outro já estava',
  corrida1.corpo.adicionados.length + corrida2.corpo.adicionados.length === 1 &&
    corrida1.corpo.jaEstavam.length + corrida2.corpo.jaEstavam.length === 1,
);
confere('importar: nenhum ID sem matrícula', (await banco.alunos.count({ where: { alunosturmas: { none: {} } } })) === 0);

// ============================================================================
// POST /turmas/:id/alunos ("Adicionar aluno": um nome, sem CSV)
// ============================================================================

const adicionarUm = (corpo) => chamar('POST', `/turmas/${turma.id}/alunos`, corpo, prof);
const quantosNaTurma = () => banco.alunosturmas.count({ where: { ClassID: turma.id } });

r = await adicionarUm({ nome: '  Eva   Lopes ' });
const eva = r.corpo;
confere(
  'adicionar: 200 com o aluno normalizado, "Aguardando primeiro acesso", com código e sem agregados',
  r.status === 200 && eva.nome === 'Eva Lopes' && eva.aguardandoPrimeiroAcesso === true && eva.temCodigo === true &&
    /^[A-Z2-9]{8}$/.test(eva.codigo) && eva.totalSessoes === 0 && eva.wpmMedio === null,
);
const linhaDaEva = await banco.alunosturmas.findFirst({ where: { ClassID: turma.id, AlunoID: eva.id } });
confere(
  'adicionar: no banco, hash e cifrado como na importação, ProfessorID do token e sem primeiro acesso',
  linhaDaEva.TokenHash?.length === 64 && linhaDaEva.TokenCifrado !== null && linhaDaEva.ProfessorID === 'u-2' && linhaDaEva.PrimeiroAcesso === null,
);
r = await chamar('GET', `/turmas/${turma.id}/alunos`, null, prof);
confere('adicionar: a lista mostra o aluno com o mesmo código (coluna Código)', r.corpo.some((a) => a.id === eva.id && a.codigo === eva.codigo));
confere('adicionar: o aluno entra com o código', (await chamar('POST', '/auth/aluno', { codigo: eva.codigo })).status === 200);

const antesDosErros = await quantosNaTurma();
r = await adicionarUm({ nome: 'éva lopes' });
confere(
  'adicionar: nome já na turma (sem maiúscula e acento) 409 ALUNO_DUPLICADO, com a mensagem do sobrenome',
  ehErro(r, 409, 'ALUNO_DUPLICADO') && r.corpo.mensagem === 'Já existe um aluno com esse nome nesta turma. Se for outra pessoa, acrescente o sobrenome.',
);
for (const [caso, corpo] of [
  ['sem nome', {}],
  ['nome vazio', { nome: '   ' }],
  ['nome de 1 letra', { nome: 'X' }],
  ['nome que não é texto', { nome: 123 }],
  ['professorId no corpo', { nome: 'Fábio Reis', professorId: 'u-1' }],
]) {
  confere(`adicionar: ${caso} 400 DADOS_INVALIDOS`, ehErro(await adicionarUm(corpo), 400, 'DADOS_INVALIDOS'));
}
confere('adicionar: nada gravado no 409 e nos 400', (await quantosNaTurma()) === antesDosErros);
confere('adicionar: nada gravado na turma-5 (de outro professor)', (await banco.alunosturmas.count({ where: { ClassID: 'turma-5', Nome: 'Intruso' } })) === 0);

// ============================================================================
// Foto de perfil: PUT/GET/DELETE /aluno/foto e /conta/foto (só a própria) e
// GET /turmas/:id/alunos/:alunoId/foto (o professor lê a dos alunos dele)
// ============================================================================

// Um WEBP 1×1 de verdade (VP8L) e cabeçalhos VP8X montados à mão para as
// dimensões (o back lê o tamanho do cabeçalho, não decodifica).
const WEBP_1X1 = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
function webpVp8x(largura, altura) {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(22, 4);
  b.write('WEBPVP8X', 8, 'latin1');
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(largura - 1, 24, 3);
  b.writeUIntLE(altura - 1, 27, 3);
  return 'data:image/webp;base64,' + b.toString('base64');
}
const leo = await entrar({ email: 'leo@teclar.dev', senha: 'senha123' });
const FOTO_DA_ANA = '/turmas/turma-1/alunos/al-43-t1/foto';

const grandeDemais = 'data:image/webp;base64,' + Buffer.concat([Buffer.from(WEBP_1X1.split(',')[1], 'base64'), Buffer.alloc(50 * 1024)]).toString('base64');
for (const [caso, imagem] of [
  ['PNG no lugar de WEBP', 'data:image/png;base64,iVBORw0KGgo='],
  ['prefixo WEBP com bytes que não são WEBP', 'data:image/webp;base64,' + Buffer.from('não sou uma imagem, só texto comprido').toString('base64')],
  ['arquivo grande (mais de 50 KB)', grandeDemais],
  ['300×300 (mais que 256)', webpVp8x(300, 300)],
  ['200×100 (não é quadrada)', webpVp8x(200, 100)],
]) {
  confere(`foto: ${caso} 400 DADOS_INVALIDOS`, ehErro(await chamar('PUT', '/aluno/foto', { imagem }, aluno), 400, 'DADOS_INVALIDOS'));
}
confere('foto: o aluno sem foto recebe 404 no GET', ehErro(await chamar('GET', '/aluno/foto', null, aluno), 404, 'NAO_ENCONTRADO'));
r = await chamar('PUT', '/aluno/foto', { imagem: webpVp8x(256, 256) }, aluno);
confere('foto: 256×256 é o limite e passa', r.status === 200);
r = await chamar('PUT', '/aluno/foto', { imagem: WEBP_1X1 }, aluno);
confere('foto do aluno: PUT 200 com o usuario e temFoto true', r.status === 200 && r.corpo.temFoto === true && r.corpo.tipo === 'aluno');
r = await chamar('GET', '/aluno/foto', null, aluno);
confere('foto do aluno: GET devolve a mesma imagem, byte a byte', r.status === 200 && r.corpo.imagem === WEBP_1X1);
confere('foto do aluno: /auth/eu diz temFoto', (await chamar('GET', '/auth/eu', null, aluno)).corpo.temFoto === true);
confere(
  'foto: não vem nas outras consultas (o omit do BancoService)',
  (await banco.alunosturmas.findFirst({ where: { AlunoID: 'al-43-t1' } })).Foto === undefined,
);

// Dono x outro: cada rota é do tipo do token, e o id sai dele.
confere('foto: token de aluno em /conta/foto 403 TIPO_INVALIDO', ehErro(await chamar('GET', '/conta/foto', null, aluno), 403, 'TIPO_INVALIDO'));
confere('foto: token de conta em /aluno/foto 403 TIPO_INVALIDO', ehErro(await chamar('PUT', '/aluno/foto', { imagem: WEBP_1X1 }, prof), 403, 'TIPO_INVALIDO'));
r = await chamar('PUT', '/conta/foto', { imagem: WEBP_1X1 }, prof);
confere('foto da conta: PUT 200 com temFoto true', r.status === 200 && r.corpo.temFoto === true && r.corpo.tipo === 'conta');
confere('foto da conta: o dono lê', (await chamar('GET', '/conta/foto', null, prof)).corpo?.imagem === WEBP_1X1);
confere('foto da conta: outra conta lê a DELA (sem foto: 404), nunca a do prof', ehErro(await chamar('GET', '/conta/foto', null, leo), 404, 'NAO_ENCONTRADO'));

// O professor lê a foto dos alunos das turmas dele, e só lê.
r = await chamar('GET', '/turmas/turma-1/alunos', null, prof);
confere(
  'lista de alunos: temFoto true só na Ana',
  r.status === 200 && r.corpo.find((a) => a.id === 'al-43-t1').temFoto === true && r.corpo.filter((a) => a.temFoto).length === 1,
);
r = await chamar('GET', FOTO_DA_ANA, null, prof);
confere('foto: o professor lê a do aluno da própria turma', r.status === 200 && r.corpo.imagem === WEBP_1X1);
confere('foto: aluno da turma, sem foto, 404', ehErro(await chamar('GET', '/turmas/turma-1/alunos/al-45/foto', null, prof), 404, 'NAO_ENCONTRADO'));
confere('foto: o aluno por outra turma do mesmo professor 404', ehErro(await chamar('GET', '/turmas/turma-2/alunos/al-43-t1/foto', null, prof), 404, 'NAO_ENCONTRADO'));
confere('foto: outra conta (leo) não lê a do aluno do prof: 404', ehErro(await chamar('GET', FOTO_DA_ANA, null, leo), 404, 'NAO_ENCONTRADO'));
confere('foto: o prof não lê a do aluno da turma do leo: 404', ehErro(await chamar('GET', '/turmas/turma-5/alunos/al-43-t5/foto', null, prof), 404, 'NAO_ENCONTRADO'));
confere('foto: token de aluno na rota do professor 403 TIPO_INVALIDO', ehErro(await chamar('GET', FOTO_DA_ANA, null, aluno), 403, 'TIPO_INVALIDO'));

confere('foto do aluno: DELETE 204', ehVazio204(await chamar('DELETE', '/aluno/foto', null, aluno)));
confere('foto do aluno: depois do DELETE, GET 404 e temFoto false', ehErro(await chamar('GET', '/aluno/foto', null, aluno), 404, 'NAO_ENCONTRADO') && (await chamar('GET', '/auth/eu', null, aluno)).corpo.temFoto === false);
confere('foto do aluno: o professor também deixa de ver (404)', ehErro(await chamar('GET', FOTO_DA_ANA, null, prof), 404, 'NAO_ENCONTRADO'));
confere('foto da conta: DELETE 204 e GET 404', ehVazio204(await chamar('DELETE', '/conta/foto', null, prof)) && ehErro(await chamar('GET', '/conta/foto', null, prof), 404, 'NAO_ENCONTRADO'));

await banco.$disconnect();
console.log(`\nTudo certo. Turma de teste criada: ${turma.id} (${turma.codigo})`);
