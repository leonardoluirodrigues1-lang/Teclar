// testar-exercicios.mjs
// Teste de fumaça das cinco rotas de /exercicios, feito por HTTP (fetch)
// contra o back rodando, sem navegador. Cobre:
//   GET    /exercicios — só os ativos do professor do token, paginado
//     (pagina 1, tudo), com atribuidoA.
//   GET    /exercicios/:id — professor (o dele) e ALUNO (com ?turma= da
//     turma dele e o exercício atribuído a ela; senão 404).
//   POST   /exercicios — 200 na forma da listagem; os 400 da validação
//     (os LIMITES do front) e do professorId no corpo.
//   PATCH  /exercicios/:id — o formulário inteiro.
//   DELETE /exercicios/:id — ARQUIVA: some da biblioteca e de todas as
//     turmas, mas a linha e as sessões ficam (conferido no banco).
//   E: sem token 401, token de aluno 403 TIPO_INVALIDO (menos no
//   GET /exercicios/:id), exercício de outro professor 404.
//
// Como rodar (em back/):
//   1. npm run seed                          (dados de teste: prof@teclar.dev, K7M2QX...)
//   2. npm run build && npm run start:prod   (em outro terminal)
//   3. npm run test:exercicios
//
// Não mexe nos exercícios do seed: edita e arquiva só os que cria. Grava
// uma sessão direto no banco (pelo BancoService do dist/), porque ainda
// não há rota de sessão do mundo Escola — é ela que prova que arquivar não
// apaga sessão. Cada execução cria exercícios "Teste <horário>" e duas
// turmas; o npm run seed apaga.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { codigoDoSeed } from './codigo-do-seed.mjs';
import './limpar-no-fim.mjs'; // apaga as contas teste-/solo- no fim
import { randomUUID } from 'node:crypto';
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

// Conta entra por e-mail (POST /auth/login); aluno, só com o código de acesso (POST /auth/aluno).
async function entrar(credenciais) {
  const r = await chamar('POST', credenciais.email ? '/auth/login' : '/auth/aluno', credenciais);
  assert.equal(r.status, 200, `login de ${JSON.stringify(credenciais)}`);
  return r.corpo.token;
}

const banco = new BancoService();
const agora = Date.now();

const prof = await entrar({ email: 'prof@teclar.dev', senha: 'senha123' });
const leo = await entrar({ email: 'leo@teclar.dev', senha: 'senha123' });
const aluno = await entrar({ codigo: await codigoDoSeed('turma-1', 'al-43-t1') });

// Um formulário válido; cada caso de 400 quebra um campo dele.
const FORMULARIO = {
  titulo: `Teste ${agora}`,
  texto: 'Primeira linha do texto,\nsegunda linha do mesmo texto.',
  dificuldade: 'medio',
  tempoLimiteSegundos: 90,
};

// ============================================================================
// Sem token (401) e token de aluno (403)
// ============================================================================

const ROTAS = [
  ['GET', '/exercicios'],
  ['POST', '/exercicios', FORMULARIO],
  ['PATCH', '/exercicios/ex-prof-1', FORMULARIO],
  ['DELETE', '/exercicios/ex-prof-1'],
];
for (const [metodo, rota, corpo] of ROTAS) {
  let r = await chamar(metodo, rota, corpo);
  confere(`${metodo} ${rota}: sem token 401 TOKEN_INVALIDO`, ehErro(r, 401, 'TOKEN_INVALIDO'));
  r = await chamar(metodo, rota, corpo, aluno);
  confere(`${metodo} ${rota}: token de aluno 403 TIPO_INVALIDO`, ehErro(r, 403, 'TIPO_INVALIDO'));
}
let r = await chamar('GET', '/exercicios/ex-prof-1?turma=turma-1');
confere('GET /exercicios/:id: sem token 401 TOKEN_INVALIDO', ehErro(r, 401, 'TOKEN_INVALIDO'));

// ============================================================================
// POST /exercicios
// ============================================================================

r = await chamar('POST', '/exercicios', FORMULARIO, prof);
confere('criar: 200', r.status === 200);
const criado = r.corpo;
confere(
  'criar: na forma da listagem, professorId do token, atribuidoA 0',
  criado.professorId === 'u-2' &&
    criado.titulo === FORMULARIO.titulo &&
    criado.dificuldade === 'medio' &&
    criado.tempoLimiteSegundos === 90 &&
    criado.atribuidoA === 0,
);
confere('criar: a quebra de linha vira espaço, como a tela faz', criado.texto === 'Primeira linha do texto, segunda linha do mesmo texto.');

for (const [caso, mudanca] of [
  ['título de 2 caracteres', { titulo: 'ab' }],
  ['título de 101 caracteres', { titulo: 'x'.repeat(101) }],
  ['texto de 19 caracteres', { texto: 'x'.repeat(19) }],
  ['texto de 2001 caracteres', { texto: 'x'.repeat(2001) }],
  ['dificuldade fora da lista', { dificuldade: 'facilima' }],
  ['tempo de 3601 segundos', { tempoLimiteSegundos: 3601 }],
  ['tempo negativo', { tempoLimiteSegundos: -1 }],
  ['tempo em texto', { tempoLimiteSegundos: '60' }],
  ['sem título', { titulo: undefined }],
  ['professorId no corpo', { professorId: 'u-2' }],
]) {
  r = await chamar('POST', '/exercicios', { ...FORMULARIO, ...mudanca }, prof);
  confere(`criar: ${caso} 400 (${r.corpo?.mensagem})`, ehErro(r, 400, 'DADOS_INVALIDOS'));
}

// ============================================================================
// GET /exercicios e GET /exercicios/:id (professor)
// ============================================================================

r = await chamar('GET', '/exercicios', null, prof);
confere('listar: 200 paginado, pagina 1 com tudo', r.status === 200 && r.corpo.pagina === 1 && r.corpo.total === r.corpo.itens.length);
confere('listar: só os de u-2', r.corpo.itens.every((ex) => ex.professorId === 'u-2'));
confere('listar: não traz o ex-prof-6 (de u-1)', !r.corpo.itens.some((ex) => ex.id === 'ex-prof-6'));
confere('listar: traz o criado', r.corpo.itens.some((ex) => ex.id === criado.id));
confere('listar: atribuidoA contado no back (ex-prof-1 está em turma)', r.corpo.itens.find((ex) => ex.id === 'ex-prof-1').atribuidoA >= 1);

r = await chamar('GET', `/exercicios/${criado.id}`, null, prof);
confere('obter: o próprio, 200 igual ao da criação', r.status === 200 && JSON.stringify(r.corpo) === JSON.stringify(criado));
r = await chamar('GET', '/exercicios/ex-prof-1?turma=turma-5', null, prof);
confere('obter: professor com ?turma= de outra conta 404 (o "Praticar" só na turma dele)', r.status === 404 && r.corpo.codigo === 'NAO_ENCONTRADO');

// ============================================================================
// GET /exercicios/:id (aluno: Ana Pires, da turma-1)
// ============================================================================

r = await chamar('GET', '/exercicios/ex-prof-1?turma=turma-1', null, aluno);
confere('aluno: exercício atribuído à turma dele 200', r.status === 200 && r.corpo.id === 'ex-prof-1' && typeof r.corpo.texto === 'string');
r = await chamar('GET', '/exercicios/ex-prof-1', null, aluno);
confere('aluno: sem ?turma= 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('GET', '/exercicios/ex-prof-1?turma=turma-2', null, aluno);
confere('aluno: ?turma= que não é a dele 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('GET', `/exercicios/${criado.id}?turma=turma-1`, null, aluno);
confere('aluno: exercício não atribuído à turma dele 404', ehErro(r, 404, 'NAO_ENCONTRADO'));

// ============================================================================
// PATCH /exercicios/:id
// ============================================================================

const editado = { titulo: `Teste ${agora} editado`, texto: 'Um texto novo com mais de vinte letras.', dificuldade: 'dificil', tempoLimiteSegundos: 0 };
r = await chamar('PATCH', `/exercicios/${criado.id}`, editado, prof);
confere(
  'atualizar: 200 como ficou',
  r.status === 200 && r.corpo.titulo === editado.titulo && r.corpo.dificuldade === 'dificil' && r.corpo.tempoLimiteSegundos === 0,
);
r = await chamar('PATCH', `/exercicios/${criado.id}`, { titulo: 'Só o título' }, prof);
confere('atualizar: formulário pela metade 400', ehErro(r, 400, 'DADOS_INVALIDOS'));
r = await chamar('PATCH', `/exercicios/${criado.id}`, { ...editado, professorId: 'u-1' }, prof);
confere('atualizar: professorId no corpo 400', ehErro(r, 400, 'DADOS_INVALIDOS'));

// ============================================================================
// Exercício de outro professor (ex-prof-6 é de u-1): 404 em tudo
// ============================================================================

for (const [metodo, corpo] of [['GET'], ['PATCH', editado], ['DELETE']]) {
  r = await chamar(metodo, '/exercicios/ex-prof-6', corpo, prof);
  confere(`${metodo} /exercicios/ex-prof-6 (outro dono): 404 NAO_ENCONTRADO`, ehErro(r, 404, 'NAO_ENCONTRADO'));
}
r = await chamar('GET', '/exercicios/nao-existe', null, prof);
confere('GET de id que não existe: 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('GET', '/exercicios/ex-prof-6', null, leo);
confere('ex-prof-6 continua intacto para o dono', r.status === 200 && r.corpo.titulo === 'Aquecimento');

// ============================================================================
// DELETE /exercicios/:id — arquiva
// ============================================================================

// Preparo: o exercício em duas turmas de teste, com um aluno e uma sessão.
const turmaA = (await chamar('POST', '/turmas', { nome: `Teste exercícios ${agora} A`, semestre: 1 }, prof)).corpo;
const turmaB = (await chamar('POST', '/turmas', { nome: `Teste exercícios ${agora} B`, semestre: 1 }, prof)).corpo;
for (const turma of [turmaA, turmaB]) {
  r = await chamar('POST', `/turmas/${turma.id}/atribuicoes`, { exercicioIds: [criado.id] }, prof);
  assert.equal(r.status, 200, 'preparo: atribuir');
}
r = await chamar('POST', `/turmas/${turmaA.id}/alunos/importar`, { nomes: ['Aluno do Teste'] }, prof);
const alunoDoTeste = r.corpo.adicionados[0];
const sessaoId = randomUUID();
await banco.sessionsprof.create({
  data: { ID: sessaoId, AlunoID: alunoDoTeste.id, ExerciseID: criado.id, ClassID: turmaA.id, WPM: 35, Precisao: 92 },
});
r = await chamar('GET', '/exercicios', null, prof);
confere('arquivar: preparo, atribuído a 2 turmas', r.corpo.itens.find((ex) => ex.id === criado.id).atribuidoA === 2);

r = await chamar('DELETE', `/exercicios/${criado.id}`, null, prof);
confere('arquivar: 204 sem corpo', r.status === 204 && r.texto === '');

r = await chamar('GET', '/exercicios', null, prof);
confere('arquivar: some da biblioteca', !r.corpo.itens.some((ex) => ex.id === criado.id));
for (const turma of [turmaA, turmaB]) {
  r = await chamar('GET', `/turmas/${turma.id}/atribuicoes`, null, prof);
  confere(`arquivar: some das atribuições da turma ${turma.nome.slice(-1)}`, r.status === 200 && r.corpo.length === 0);
}
r = await chamar('GET', `/exercicios/${criado.id}`, null, prof);
confere('arquivar: GET dele 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('PATCH', `/exercicios/${criado.id}`, editado, prof);
confere('arquivar: PATCH dele 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('DELETE', `/exercicios/${criado.id}`, null, prof);
confere('arquivar: arquivar de novo 404', ehErro(r, 404, 'NAO_ENCONTRADO'));
r = await chamar('POST', `/turmas/${turmaA.id}/atribuicoes`, { exercicioIds: [criado.id] }, prof);
confere('arquivar: atribuir de novo 404', ehErro(r, 404, 'NAO_ENCONTRADO'));

// O que já foi feito fica: a linha (Ativo = false) e a sessão.
const linha = await banco.exerciciosprof.findUnique({ where: { ExerciseID: criado.id } });
confere('arquivar: a linha continua no banco, com Ativo = false', linha !== null && linha.Ativo === false);
confere('arquivar: as atribuições dele foram apagadas', (await banco.atribuicoesprof.count({ where: { ExerciseID: criado.id } })) === 0);
confere('arquivar: a sessão do aluno continua', (await banco.sessionsprof.count({ where: { ID: sessaoId } })) === 1);
r = await chamar('GET', `/turmas/${turmaA.id}/alunos/${alunoDoTeste.id}/desempenho`, null, prof);
confere('arquivar: o histórico do aluno não muda', r.status === 200 && r.corpo.sessoes.some((s) => s.id === sessaoId && s.exerciseId === criado.id));

// ============================================================================
// Exercícios do sistema: GET /exercicios/sistema (as lições do Solo, só leitura)
// ============================================================================

r = await chamar('GET', '/exercicios/sistema', null, prof);
const licoesAtivas = await banco.exerciciossolo.findMany({ where: { Ativo: true }, orderBy: { Ordem: 'asc' } });
confere(
  'sistema: 200 com todas as lições ativas, na ordem do percurso',
  r.status === 200 && r.corpo.length === licoesAtivas.length && r.corpo.map((e) => e.id).join() === licoesAtivas.map((l) => l.ExerciseID).join(),
);
const primeiraDoSistema = r.corpo[0];
confere(
  'sistema: cada uma com título, nível, dificuldade, tempo e o texto montado',
  primeiraDoSistema.titulo === licoesAtivas[0].Titulo &&
    primeiraDoSistema.nivel === licoesAtivas[0].Nivel &&
    ['facil', 'medio', 'dificil'].includes(primeiraDoSistema.dificuldade) &&
    primeiraDoSistema.tempoLimiteSegundos === (licoesAtivas[0].Tempo_Limite_Segundos ?? 0) &&
    primeiraDoSistema.texto === licoesAtivas[0].Texto,
);
confere('sistema: a mesma lista para outra conta', JSON.stringify((await chamar('GET', '/exercicios/sistema', null, leo)).corpo) === JSON.stringify(r.corpo));
confere('sistema: token de aluno 403 TIPO_INVALIDO', ehErro(await chamar('GET', '/exercicios/sistema', null, aluno), 403, 'TIPO_INVALIDO'));
confere('sistema: sem token 401', (await chamar('GET', '/exercicios/sistema')).status === 401);
confere(
  'sistema: só leitura (PATCH e DELETE numa lição são 404, como exercício de outra conta)',
  ehErro(await chamar('PATCH', `/exercicios/${primeiraDoSistema.id}`, FORMULARIO, prof), 404, 'NAO_ENCONTRADO') &&
    ehErro(await chamar('DELETE', `/exercicios/${primeiraDoSistema.id}`, null, prof), 404, 'NAO_ENCONTRADO'),
);

// ============================================================================
// "Usar na minha biblioteca": POST /exercicios/sistema/:id/copiar
// ============================================================================

const licaoCopiada = (await chamar('GET', '/exercicios/sistema', null, prof)).corpo[1];
const outraLicao = licoesAtivas[2].ExerciseID;
// Quantas cópias da lição o professor tem (ativas ou não): o id começa por sis-<lição>-.
const copiasDe = (licaoId, dono) => banco.exerciciosprof.count({ where: { ProfessorID: dono, ExerciseID: { startsWith: `sis-${licaoId}-` } } });
r = await chamar('POST', `/exercicios/sistema/${licaoCopiada.id}/copiar`, null, prof);
const copia = r.corpo?.exercicio;
confere(
  'copiar: 200, jaExistia false, com título, texto, dificuldade e tempo da lição',
  r.status === 200 && r.corpo.jaExistia === false && copia.titulo === licaoCopiada.titulo && copia.texto === licaoCopiada.texto &&
    copia.dificuldade === licaoCopiada.dificuldade && copia.tempoLimiteSegundos === licaoCopiada.tempoLimiteSegundos &&
    copia.professorId === 'u-2' && copia.atribuidoA === 0,
);
confere('copiar: a cópia aparece em GET /exercicios (Meus exercícios)', (await chamar('GET', '/exercicios', null, prof)).corpo.itens.some((e) => e.id === copia.id));
confere(
  'copiar: a lista do sistema diz naBiblioteca só nela',
  (await chamar('GET', '/exercicios/sistema', null, prof)).corpo.filter((e) => e.naBiblioteca).map((e) => `${e.id}=${e.naBiblioteca}`).join() === `${licaoCopiada.id}=${copia.id}`,
);
r = await chamar('POST', `/exercicios/sistema/${licaoCopiada.id}/copiar`, null, prof);
confere('copiar de novo: a mesma cópia, jaExistia true', r.status === 200 && r.corpo.jaExistia === true && r.corpo.exercicio.id === copia.id);
const juntas = await Promise.all([1, 2, 3].map(() => chamar('POST', `/exercicios/sistema/${outraLicao}/copiar`, null, prof)));
confere(
  'copiar: três pedidos juntos dão 200 e a mesma cópia',
  juntas.every((x) => x.status === 200) && new Set(juntas.map((x) => x.corpo.exercicio.id)).size === 1,
);
confere(
  'copiar: nunca duplica (uma linha por lição em ExerciciosProf do professor)',
  (await copiasDe(licaoCopiada.id, 'u-2')) === 1 && (await copiasDe(outraLicao, 'u-2')) === 1,
);
confere('copiar: a cópia é editável como qualquer exercício', (await chamar('PATCH', `/exercicios/${copia.id}`, { ...FORMULARIO, titulo: `${licaoCopiada.titulo} (minha)` }, prof)).status === 200);

// Professor A x professor B: cada um vê só as próprias cópias.
confere('outra conta: a cópia do prof não aparece no GET /exercicios do leo', !(await chamar('GET', '/exercicios', null, leo)).corpo.itens.some((e) => e.id === copia.id));
confere('outra conta: GET /exercicios/:id da cópia do prof é 404 para o leo', ehErro(await chamar('GET', `/exercicios/${copia.id}`, null, leo), 404, 'NAO_ENCONTRADO'));
confere('outra conta: para o leo a lição não está na biblioteca', (await chamar('GET', '/exercicios/sistema', null, leo)).corpo.find((e) => e.id === licaoCopiada.id).naBiblioteca === null);
r = await chamar('POST', `/exercicios/sistema/${licaoCopiada.id}/copiar`, null, leo);
confere(
  'outra conta: o leo faz a própria cópia, com outro id e o texto original',
  r.status === 200 && r.corpo.jaExistia === false && r.corpo.exercicio.id !== copia.id && r.corpo.exercicio.professorId === 'u-1' && r.corpo.exercicio.titulo === licaoCopiada.titulo,
);
const copiaDoLeo = r.corpo.exercicio;

// Arquivada, a cópia volta com o "Usar" (como estava, editada).
await chamar('DELETE', `/exercicios/${copiaDoLeo.id}`, null, leo);
confere('arquivada: a lição volta a não estar na biblioteca', (await chamar('GET', '/exercicios/sistema', null, leo)).corpo.find((e) => e.id === licaoCopiada.id).naBiblioteca === null);
r = await chamar('POST', `/exercicios/sistema/${licaoCopiada.id}/copiar`, null, leo);
confere(
  'arquivada: copiar de novo reativa a mesma, sem duplicar',
  r.status === 200 && r.corpo.jaExistia === false && r.corpo.exercicio.id === copiaDoLeo.id && (await copiasDe(licaoCopiada.id, 'u-1')) === 1,
);

confere('copiar: token de aluno 403 TIPO_INVALIDO', ehErro(await chamar('POST', `/exercicios/sistema/${licaoCopiada.id}/copiar`, null, aluno), 403, 'TIPO_INVALIDO'));
confere('copiar: lição que não existe 404', ehErro(await chamar('POST', '/exercicios/sistema/solo-999/copiar', null, prof), 404, 'NAO_ENCONTRADO'));
confere('copiar: exercício do professor não é lição (404)', ehErro(await chamar('POST', `/exercicios/sistema/${copia.id}/copiar`, null, prof), 404, 'NAO_ENCONTRADO'));

await banco.$disconnect();
console.log(`\nTudo certo. Exercício de teste (arquivado): ${criado.id}`);
