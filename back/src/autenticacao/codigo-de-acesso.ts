// O código de acesso individual da matrícula: é com ele, e só com ele, que
// o aluno entra (POST /auth/aluno). O código diz QUEM entra e EM QUAL turma.
//
// Por que assim:
//   - É credencial: nasce aqui no servidor, com randomInt (aleatório de
//     criptografia), e nunca na tela.
//   - O banco guarda só o hash (alunosturmas.TokenHash). É SHA-256, e não
//     bcrypt, porque o login acha a matrícula PELO código (WHERE TokenHash =
//     ?), e o bcrypt dá um hash diferente a cada vez. Com 8 caracteres de 31
//     possíveis (~40 bits) e o limite de códigos errados por IP, chutar não
//     compensa.
//   - O valor original sai uma vez, na resposta ao professor que emitiu.
//     Emitir de novo troca o hash: o código anterior deixa de valer.
import { createHash, randomInt } from 'node:crypto';

// Sem 0/O, 1/I/L: a criança copia do papel e não pode confundir.
const LETRAS_DO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TAMANHO_DO_CODIGO = 8;

export interface CodigoGerado {
  codigo: string;
  hash: string;
}

export function gerarCodigoDeAcesso(): CodigoGerado {
  let codigo = '';
  for (let i = 0; i < TAMANHO_DO_CODIGO; i++) {
    codigo += LETRAS_DO_CODIGO[randomInt(LETRAS_DO_CODIGO.length)];
  }
  return { codigo, hash: hashDoCodigo(codigo) };
}

// O código como o aluno digitou: minúsculo, com espaço ou hífen ("abcd-2345")
// vira a forma gerada ("ABCD2345").
export function normalizarCodigoDeAcesso(valor: unknown): string {
  return String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashDoCodigo(codigo: string): string {
  return createHash('sha256').update(codigo).digest('hex');
}
