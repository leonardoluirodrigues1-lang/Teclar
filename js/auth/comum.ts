// O que Login.tsx e Cadastro.tsx compartilham e NÃO é React: a tradução
// de erro da API. Tudo aqui é utilidade pura — função que recebe valor e
// devolve valor. O campo de estrelas que morava aqui foi para
// js/componentes/campoDeEstrelas.ts, que agora serve todas as telas. As peças de FORMULÁRIO que o comum.js tinha (erro
// embaixo do campo, botão ocupado, mostrar/esconder senha) viraram estado,
// hook e componente em ./Formulario.tsx, porque dependem do ciclo de
// render. Regra de dedo: se só uma tela usa, mora na tela.
//
// A "escolha de perfil" que morava aqui (?perfil= na URL + sessionStorage)
// saiu: o login vem antes de qualquer escolha, e Solo/Professor é modo da
// conta, gravado pelo sessao.ts depois do login — não perfil.

// 1. Erros da API traduzidos para a tela
// A tela decide pelo CÓDIGO, nunca pela mensagem do servidor: texto de back
// muda, vem em inglês, vem com detalhe técnico ou vaza informação. E o
// status HTTP nunca aparece para a pessoa.

export const MENSAGENS = {
  CREDENCIAIS: 'E-mail ou senha incorretos.',
  INATIVA: 'Esta conta está desativada.',
  // 429 do login: 5 senhas erradas no mesmo minuto (back/src/autenticacao/tentativas-de-login.ts).
  MUITAS_TENTATIVAS: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
  // Rede fora, ou o back não acordou em 1 min (ver nucleo/insistir.ts).
  CONEXAO: 'Não conseguimos falar com o servidor. Confira a internet e tente de novo em instantes.',
};

/** A forma que se lê de um erro de API, seja o ErroApi ou o do mock. */
interface ErroComStatus {
  name?: string;
  status?: number;
  codigo?: string | null;
}

/**
 * Traduz a falha de uma chamada de autenticação.
 * `credenciais` é a frase do 401 desta tela (muda entre conta e aluno);
 * `inativa`, a do 403; `dadosInvalidos`, a do 400 (só o login de aluno tem).
 * O 409 NÃO passa por aqui: ele é erro de campo, e quem chama trata.
 */
export function mensagemDoErro(
  excecao: unknown,
  {
    credenciais = MENSAGENS.CREDENCIAIS,
    inativa = MENSAGENS.INATIVA,
    dadosInvalidos,
  }: { credenciais?: string; inativa?: string; dadosInvalidos?: string } = {}
): string {
  // Duck typing, não instanceof: o erro do mock (js/nucleo/mocks.ts) tem a
  // mesma forma do ErroApi mas não é instância dele.
  const erro = excecao as ErroComStatus | null | undefined;
  const daApi = erro?.name === 'ErroApi';

  if (daApi && erro.status === 401) return credenciais;
  if (daApi && erro.status === 403) return inativa;
  if (daApi && erro.status === 429) return MENSAGENS.MUITAS_TENTATIVAS;
  if (daApi && erro.status === 400 && erro.codigo === 'DADOS_INVALIDOS' && dadosInvalidos) return dadosInvalidos;

  // Erro que não veio da API (bug, resposta fora do formato) some da tela,
  // mas não do console — é lá que ele serve para alguma coisa.
  if (!daApi) console.error(excecao);

  // Todo o resto — 500, 501, rede fora — é a mesma frase para quem está na
  // tela. Status HTTP e texto cru do servidor nunca aparecem.
  return MENSAGENS.CONEXAO;
}

// --- Entrada do aluno (o código de acesso, no Login.tsx) ---------------------

export const MENSAGENS_DO_ALUNO = {
  CODIGO_INVALIDO: 'Código de acesso não encontrado. Confira as letras e os números com o professor.',
  INATIVA: 'Esta turma foi arquivada ou o seu acesso foi desativado. Fale com o professor.',
  // 429: códigos errados demais deste computador (o limite por IP do back).
  CODIGOS_DEMAIS: 'Muitos códigos errados seguidos. Espere um minuto e tente de novo.',
};

/** O código de acesso não abriu a sala. */
export function mensagemDaEntrada(excecao: unknown): string {
  const erro = excecao as ErroComStatus | null | undefined;
  if (erro?.name === 'ErroApi' && erro.status === 429) return MENSAGENS_DO_ALUNO.CODIGOS_DEMAIS;
  return mensagemDoErro(excecao, { credenciais: MENSAGENS_DO_ALUNO.CODIGO_INVALIDO, inativa: MENSAGENS_DO_ALUNO.INATIVA });
}

/** O 409 do cadastro: e-mail já com conta. Quem chama mostra no campo. */
export function ehConflito(excecao: unknown): boolean {
  const erro = excecao as ErroComStatus | null | undefined;
  return erro?.name === 'ErroApi' && erro.status === 409;
}
