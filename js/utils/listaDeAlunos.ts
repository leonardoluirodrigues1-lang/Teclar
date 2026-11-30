// A lista de alunos em CSV, lida para a importação. Um leitor só para os
// dois lugares que importam: o formulário "Criar turma" e a aba Alunos de
// uma turma existente. Recebe o texto do arquivo e a turma de destino e
// devolve, linha a linha, o nome e o que há de errado. Não fala com a API:
// quem cria a matrícula e o código de acesso é o back.
//
// O arquivo tem o cabeçalho nome_aluno;ano_turma;nome_turma (o modelo
// abaixo). ano_turma e nome_turma servem só para conferir se a linha é da
// turma de destino. A coluna senha_aluno, de modelos antigos, é aceita e
// descartada: o aluno entra pelo código, e a senha nem é lida para dentro
// das linhas (não aparece na prévia, não vai para o back).
//
// Sem cabeçalho, as colunas valem pela posição do modelo: nome, ano, turma.

import { parsearCsv, separarCabecalho } from './csv.js';

export const COLUNA_NOME = 'nome_aluno';
export const COLUNA_ANO = 'ano_turma';
export const COLUNA_TURMA = 'nome_turma';
const COLUNA_SENHA_ANTIGA = 'senha_aluno';

// Linhas em branco que o modelo traz para o professor preencher. Uma sala
// passa pouco disso; linha sem nome é ignorada na leitura.
const LINHAS_DO_MODELO = 40;

// Os mesmos limites do back (alunosturmas.Nome: 2 a 150).
const NOME_MINIMO = 2;
const NOME_MAXIMO = 150;

/** A turma que vai receber os alunos. */
export interface TurmaDeDestino {
  nome: string;
  ano: number | null;
}

/** Uma linha do arquivo, pronta para a prévia. */
export interface LinhaDaLista {
  /** O número da linha na planilha (a partir de 1, contando o cabeçalho). */
  linha: number;
  nome: string;
  /** O que impede importar esta linha; null quando ela vai para o back. */
  problema: string | null;
  /** Vai para o back, mas merece uma olhada (o nome já está na turma). */
  aviso: string | null;
}

export interface LeituraDaLista {
  linhas: LinhaDaLista[];
  /** Problema do arquivo inteiro (sem a coluna do nome); null se leu. */
  erro: string | null;
}

/**
 * Lê o CSV para a prévia. `jaNaTurma`: os nomes que a turma já tem, para
 * avisar a linha de um nome igual (pode ser a mesma pessoa ou outra).
 */
export function lerListaDeAlunos(texto: string, destino: TurmaDeDestino, jaNaTurma: readonly string[] = []): LeituraDaLista {
  const { linhas } = parsearCsv(texto);
  const { cabecalho, dados, primeiraLinha } = separarCabecalho(linhas, [COLUNA_NOME, COLUNA_ANO, COLUNA_TURMA, COLUNA_SENHA_ANTIGA]);

  // Onde está cada coluna. Com cabeçalho, pelo nome (a ordem pode mudar,
  // e o modelo antigo tem senha_aluno no meio); sem, pela posição do modelo.
  const indice = (coluna: string, posicao: number) =>
    cabecalho ? cabecalho.findIndex((celula) => chave(celula) === coluna) : posicao;
  const colunaNome = indice(COLUNA_NOME, 0);
  const colunaAno = indice(COLUNA_ANO, 1);
  const colunaTurma = indice(COLUNA_TURMA, 2);
  if (colunaNome < 0) {
    return { linhas: [], erro: `O arquivo não tem a coluna ${COLUNA_NOME}. Use o modelo.` };
  }

  const anoDaTurma = destino.ano === null ? '' : String(destino.ano);
  const naTurma = new Set(jaNaTurma.map(chave));
  const vistos = new Map<string, number>();
  const resultado: LinhaDaLista[] = [];

  dados.forEach((celulas, i) => {
    const linha = primeiraLinha + i;
    const nome = (celulas[colunaNome] ?? '').trim().replace(/\s+/g, ' ');
    // Sem nome não é aluno: linha em branco ou do modelo ainda não preenchida.
    if (nome === '') return;

    const ano = (celulas[colunaAno] ?? '').trim();
    const turma = (celulas[colunaTurma] ?? '').trim();
    let problema: string | null = null;
    if (nome.length < NOME_MINIMO || nome.length > NOME_MAXIMO) {
      problema = `O nome precisa ter de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres.`;
    } else if ((ano !== '' && ano !== anoDaTurma) || (turma !== '' && chave(turma) !== chave(destino.nome))) {
      // Em branco não diverge: o modelo preenche, mas a coluna não é obrigatória.
      problema = `Esta linha é de outra turma (${ano || 'sem ano'} · ${turma || 'sem nome'}). Corrija ou tire do arquivo.`;
    } else if (vistos.has(chave(nome))) {
      problema = `Nome repetido (igual ao da linha ${vistos.get(chave(nome))}). Se são pessoas diferentes, acrescente o sobrenome.`;
    }
    if (!vistos.has(chave(nome))) vistos.set(chave(nome), linha);

    const aviso =
      problema === null && naTurma.has(chave(nome))
        ? 'Já está na turma: a matrícula e o código continuam. Se for outra pessoa com o mesmo nome, acrescente o sobrenome.'
        : null;
    resultado.push({ linha, nome, problema, aviso });
  });

  return { linhas: resultado, erro: null };
}

/** Os nomes que vão para o back: as linhas sem problema. */
export function nomesParaImportar(linhas: readonly LinhaDaLista[]): string[] {
  return linhas.filter((l) => l.problema === null).map((l) => l.nome);
}

/** O modelo para baixar: o cabeçalho e linhas com o ano e a turma já preenchidos. */
export function modeloDaLista(destino: TurmaDeDestino): string[][] {
  const ano = destino.ano === null ? '' : String(destino.ano);
  return [[COLUNA_NOME, COLUNA_ANO, COLUNA_TURMA], ...Array.from({ length: LINHAS_DO_MODELO }, () => ['', ano, destino.nome.trim()])];
}

// Como o back compara nomes (a collation do banco): sem acento, sem
// maiúscula, espaço repetido vira um.
function chave(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}
