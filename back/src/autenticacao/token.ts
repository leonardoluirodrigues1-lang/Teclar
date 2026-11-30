// O que vai dentro do token de login (JWT) e como ele é assinado. Usado
// pelos dois lados: o login, que emite o token, e o guard, que o confere.

// Quem entrou e por qual tabela. "conta" é a tabela Users (entra por
// e-mail); "aluno" é a matrícula em alunosturmas (entra pelo código de
// acesso individual). É do token que toda rota tira a identidade: nenhuma confia em id
// mandado pela tela.
export type TipoDeLogin = 'conta' | 'aluno';

// O conteúdo do token. "sub" (subject) é o nome padrão do JWT para "de
// quem é este token"; aqui é o Users.ID ou o Alunos.ID. No aluno vai
// também a turma: o mesmo AlunoID pode estar em mais de uma turma, e a
// matrícula é o par (turma, aluno).
export interface ConteudoDoToken {
  sub: string;
  tipo: TipoDeLogin;
  turma?: string;
}

// A identidade que o guard entrega às rotas, já com nomes nossos.
// turma: só no aluno (o guard recusa token de aluno sem ela).
export interface Identidade {
  id: string;
  tipo: TipoDeLogin;
  turma?: string;
}

// A matrícula do token de aluno, na forma da chave de alunosturmas.
export function matriculaDoToken(identidade: Identidade) {
  return { ClassID_AlunoID: { ClassID: identidade.turma ?? '', AlunoID: identidade.id } };
}

// Quanto tempo o token vale. Oito horas cobrem um turno de aula inteiro sem
// pedir login de novo; depois disso, a tela recebe 401 e volta ao login.
export const VALIDADE_DO_TOKEN = '8h';

// O segredo vem do .env e nunca do código: quem tiver o segredo consegue
// assinar um token dizendo ser qualquer pessoa. Sem ele o back nem sobe —
// melhor do que subir assinando com "undefined".
export function segredoDoJwt(): string {
  // JWT_SECRET é o nome no Render; JWT_SEGREDO é o do .env local antigo.
  const segredo = process.env.JWT_SECRET || process.env.JWT_SEGREDO;
  if (!segredo) {
    throw new Error('JWT_SECRET não definido (ou JWT_SEGREDO no .env). Veja o .env.example.');
  }
  return segredo;
}
