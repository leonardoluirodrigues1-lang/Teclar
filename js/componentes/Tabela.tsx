// A tabela sólida das telas do professor (turma: alunos e exercícios;
// matrícula: prévia do CSV). É a ÚNICA superfície sólida dessas telas —
// decisão do projeto: vidro é para painel e pílula, não para uma grade de
// números que precisa de contraste estável. Mesmo markup e mesmas classes
// que js/professor/turma.js montava à mão (.tabela-painel > .tabela).
//
// Cabeçalho com `campo` é ordenável: vira botão .tabela-ordenar com a seta,
// e o aria-sort acompanha o estado para quem usa leitor de tela. A REGRA de
// ordenação (nulo por último, etc.) fica com a tela: este componente só
// diz qual cabeçalho foi clicado e em que direção.
//
// As linhas entram escalonadas (.entrada-escalonada, css/base/movimento.css)
// só até o primeiro clique de ordenação. Reordenar move as <tr> no DOM, e
// o navegador reinicia a animação de um elemento movido: a tabela inteira
// piscaria a cada clique. Reordenar não é entrada.

import { comPpm } from './Ppm.js';
import { useState, type ReactNode } from 'react';

export interface Ordenacao {
  /** null = ordem em que o back mandou. */
  campo: string | null;
  direcao: 'asc' | 'desc';
}

export interface ColunaTabela<T> {
  rotulo: string;
  /** Presente: o cabeçalho ordena por este campo. */
  campo?: string;
  /** Classe do <td> (col-mono, col-numero...), fixa ou por linha. */
  classe?: string | ((linha: T) => string | undefined);
  /** Fica parada à esquerda quando a tabela rola para o lado (col-fixa). */
  fixa?: boolean;
  celula: (linha: T) => ReactNode;
}

interface PropsTabela<T> {
  colunas: ColunaTabela<T>[];
  linhas: T[];
  chave: (linha: T) => string;
  classeLinha?: (linha: T) => string | undefined;
  ordenacao?: Ordenacao;
  aoOrdenar?: (ordenacao: Ordenacao) => void;
  /** Vai depois da tabela, dentro do painel (ex.: "Mostrando as 10 primeiras…"). */
  rodape?: ReactNode;
}

export function Tabela<T>({
  colunas,
  linhas,
  chave,
  classeLinha,
  ordenacao,
  aoOrdenar,
  rodape,
}: PropsTabela<T>) {
  const [jaReordenou, setJaReordenou] = useState(false);

  // Ordena pelo campo dado, alterna asc/desc num campo já ativo.
  function ordenarPor(campo: string) {
    if (!ordenacao || !aoOrdenar) return;
    setJaReordenou(true);
    if (ordenacao.campo === campo) {
      aoOrdenar({ campo, direcao: ordenacao.direcao === 'asc' ? 'desc' : 'asc' });
    } else {
      aoOrdenar({ campo, direcao: 'asc' });
    }
  }

  function classeDe(coluna: ColunaTabela<T>, linha: T): string | undefined {
    const classe = typeof coluna.classe === 'function' ? coluna.classe(linha) : coluna.classe;
    return coluna.fixa ? [classe, 'col-fixa'].filter(Boolean).join(' ') : classe;
  }

  return (
    <div className="tabela-painel">
      <table className="tabela">
        <thead>
          <tr>
            {colunas.map((coluna) => {
              if (!coluna.campo) {
                return (
                  <th key={coluna.rotulo} scope="col" className={coluna.fixa ? 'col-fixa' : undefined}>
                    {comPpm(coluna.rotulo)}
                  </th>
                );
              }
              const ativo = ordenacao?.campo === coluna.campo;
              const direcao = ordenacao?.direcao ?? 'asc';
              return (
                <th
                  key={coluna.rotulo}
                  scope="col"
                  className={coluna.fixa ? 'col-fixa' : undefined}
                  aria-sort={ativo ? (direcao === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    className="tabela-ordenar"
                    onClick={() => ordenarPor(coluna.campo)}
                  >
                    {comPpm(coluna.rotulo)}
                    <span className="tabela-ordenar-seta" aria-hidden="true">
                      {ativo && direcao === 'desc' ? '▼' : '▲'}
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={jaReordenou ? undefined : 'entrada-escalonada'}>
          {linhas.map((linha) => (
            <tr key={chave(linha)} className={classeLinha?.(linha)}>
              {colunas.map((coluna) => (
                <td key={coluna.rotulo} className={classeDe(coluna, linha)}>
                  {coluna.celula(linha)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rodape}
    </div>
  );
}
