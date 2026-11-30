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
//   - O código também fica cifrado (alunosturmas.TokenCifrado, AES-256-GCM
//     com a chave derivada da DATABASE_URL, só no back), para o professor
//     responsável voltar a vê-lo na aba Alunos. O login nunca usa o cifrado.
//     Emitir de novo troca o hash e o cifrado: o código anterior deixa de valer.
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';

// Sem 0/O, 1/I/L: a criança copia do papel e não pode confundir.
const LETRAS_DO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TAMANHO_DO_CODIGO = 8;

export interface CodigoGerado {
  codigo: string;
  hash: string;
  cifrado: string;
}

export function gerarCodigoDeAcesso(): CodigoGerado {
  let codigo = '';
  for (let i = 0; i < TAMANHO_DO_CODIGO; i++) {
    codigo += LETRAS_DO_CODIGO[randomInt(LETRAS_DO_CODIGO.length)];
  }
  return { codigo, hash: hashDoCodigo(codigo), cifrado: cifrarCodigo(codigo) };
}

// O código como o aluno digitou: minúsculo, com espaço ou hífen ("abcd-2345")
// vira a forma gerada ("ABCD2345").
export function normalizarCodigoDeAcesso(valor: unknown): string {
  return String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashDoCodigo(codigo: string): string {
  return createHash('sha256').update(codigo).digest('hex');
}

// A chave do AES-256-GCM sai da DATABASE_URL (SHA-256 com um prefixo de
// versão): sem variável extra para configurar no Render, e o back já não
// sobe sem a DATABASE_URL. Quem lê a URL já poderia trocar o TokenHash, então
// derivar dela não abre acesso novo. Trocar a senha do banco muda a chave:
// os códigos somem da tela (codigo null), o login segue pelo hash e basta
// o professor reemitir.
export function chaveDosCodigos(): Buffer {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL não definida: sem ela não há chave para os códigos de acesso.');
  }
  return createHash('sha256').update('teclar-codigos-v1:' + url).digest();
}

// base64url de IV (12) + tag (16) + código: 48 caracteres, cabe no VARCHAR(64).
export function cifrarCodigo(codigo: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chaveDosCodigos(), iv);
  const corpo = Buffer.concat([cifra.update(codigo, 'utf8'), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString('base64url');
}

// null quando não abre (chave trocada, linha adulterada): a tela mostra
// "Emitir código" em vez de derrubar a lista inteira.
export function abrirCodigo(cifrado: string | null): string | null {
  if (!cifrado) return null;
  try {
    const bytes = Buffer.from(cifrado, 'base64url');
    const decifra = createDecipheriv('aes-256-gcm', chaveDosCodigos(), bytes.subarray(0, 12));
    decifra.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decifra.update(bytes.subarray(28)), decifra.final()]).toString('utf8');
  } catch {
    return null;
  }
}
