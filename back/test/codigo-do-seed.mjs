// codigo-do-seed.mjs
// Os códigos de acesso dos alunos da demo são sorteados a cada npm run seed
// (o seed imprime a lista). A suíte que precisa entrar como um aluno da demo
// pede um código novo ao back pela rota do professor dono da turma, o mesmo
// caminho da tela, e entra com ele. O código anterior daquele aluno deixa de
// valer; os tokens já emitidos continuam valendo.
//
// Só para as turmas do prof@teclar.dev (turma-1, turma-2, turma-4...).
const URL = 'http://localhost:3000/api';

async function postar(rota, corpo, token) {
  const resposta = await fetch(URL + rota, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = await resposta.json();
  if (resposta.status !== 200) {
    throw new Error(`codigoDoSeed: ${rota} deu ${resposta.status} ${JSON.stringify(json)}`);
  }
  return json;
}

export async function codigoDoSeed(turmaId, alunoId) {
  const { token } = await postar('/auth/login', { email: 'prof@teclar.dev', senha: 'senha123' });
  const { codigo } = await postar(`/turmas/${turmaId}/alunos/${alunoId}/codigo`, null, token);
  return codigo;
}
