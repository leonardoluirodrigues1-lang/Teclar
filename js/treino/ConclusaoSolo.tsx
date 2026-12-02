// ConclusaoSolo.tsx — o corpo do card "Lição concluída" do Solo.
//
// Por que existe: o modal de fim do treino (treino/Treino.tsx) é o mesmo
// para Solo, aluno e prévia do professor. No Solo o card ficou maior — um
// resumo da tentativa e o gráfico "Minha evolução nesta lição" lado a lado —
// e o aluno e o professor continuam com o modal de antes. Este arquivo é só
// o conteúdo; o título, os botões e quando abrir ficam no Treino.tsx.
//
// O gráfico é o mesmo <Grafico> (Chart.js) do relatório do professor, com
// "Ver os números do gráfico" embaixo, como lá. Cada ponto é uma tentativa
// concluída desta lição (utils/desempenho.ts, tentativasDaLicao), e o
// último — maior — é a que acabou de ser feita. O CSS está em
// css/componentes/conclusao-solo.css.

import type { ReactNode } from 'react';
import type { DadosSessaoTreino, RespostaSessaoSolo } from '../nucleo/tipos.js';
import { CONFIG } from '../config.js';
import { comPpm } from '../componentes/Ppm.js';
import { Grafico } from '../componentes/Grafico.js';
import { NumeroQueConta } from '../componentes/NumeroQueConta.js';
import { formatarTempo } from './BlocoDeMetricas.js';
import { formatarDataHora } from '../utils/formato.js';
import type { TentativaDaLicao } from '../utils/desempenho.js';

const PRECISAO_MINIMA = CONFIG.METAS.PRECISAO_ALVO;

export interface PropsConclusaoSolo {
  metricas: DadosSessaoTreino;
  corrigidos: number;
  /** null: a sessão ficou na fila (sem rede), e o back não respondeu. */
  recompensa: RespostaSessaoSolo | null;
  /** 'carregando' enquanto o histórico vem; null se não deu para buscar. */
  tentativas: TentativaDaLicao[] | 'carregando' | null;
  /** Frases de estado: fila sem rede, "verificando a próxima"... */
  avisos: string[];
}

// Um selo do cabeçalho: XP, nível, recorde.
function Selo({ children }: { children: ReactNode }) {
  return <li className="conclusao-selo">{children}</li>;
}

function Resumo({ metricas, corrigidos }: { metricas: DadosSessaoTreino; corrigidos: number }) {
  return (
    <section className="conclusao-resumo" aria-labelledby="conclusao-titulo-resumo">
      <h3 className="conclusao-rotulo" id="conclusao-titulo-resumo">
        Resumo da tentativa
      </h3>
      {/* PPM e precisão em destaque; o resto agrupado embaixo, menor. */}
      <dl className="conclusao-principais">
        <div>
          <dt>{comPpm('PPM')}</dt>
          <dd>
            <NumeroQueConta valor={metricas.wpm} />
          </dd>
        </div>
        <div>
          <dt>Precisão</dt>
          <dd className={metricas.precisao < PRECISAO_MINIMA ? 'abaixo' : undefined}>
            <NumeroQueConta valor={metricas.precisao} />
            <span className="conclusao-unidade">%</span>
          </dd>
        </div>
      </dl>
      <dl className="conclusao-secundarias">
        <div>
          <dt>Acertos</dt>
          <dd>{metricas.acertos}</dd>
        </div>
        <div>
          <dt>Erros</dt>
          <dd>{metricas.erros}</dd>
        </div>
        <div>
          <dt>Corrigidos</dt>
          <dd>{corrigidos}</dd>
        </div>
        <div>
          <dt>Tempo total</dt>
          <dd>{formatarTempo(metricas.tempo_gasto_segundos)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Evolucao({ tentativas }: { tentativas: PropsConclusaoSolo['tentativas'] }) {
  let corpo: ReactNode;
  if (tentativas === 'carregando') {
    corpo = <p className="conclusao-nota">Carregando suas tentativas…</p>;
  } else if (tentativas == null) {
    corpo = <p className="conclusao-nota">Não foi possível carregar suas tentativas agora. O gráfico aparece na próxima vez.</p>;
  } else {
    const ultima = tentativas.length - 1;
    corpo = (
      <>
        <Grafico
          tipo="line"
          rotulos={tentativas.map((_, i) => `${i + 1}ª`)}
          series={[{ rotulo: 'PPM', dados: tentativas.map((t) => t.wpm) }]}
          unidades={['PPM']}
          destaque={ultima}
          eixos={{ x: 'Tentativas', y: 'PPM' }}
          descricao={`Gráfico de linha: PPM em ${tentativas.length} ${tentativas.length === 1 ? 'tentativa' : 'tentativas'} desta lição, a última é a de agora. Os números estão logo abaixo.`}
        />
        <p className="conclusao-nota">
          {tentativas.length === 1
            ? 'Primeira tentativa registrada. Ao refazer a lição, você poderá comparar seu desempenho.'
            : 'O ponto maior é esta tentativa.'}
        </p>
        <details className="conclusao-numeros">
          <summary>Ver os números do gráfico</summary>
          <table>
            <thead>
              <tr>
                <th scope="col">Tentativa</th>
                <th scope="col">Data</th>
                <th scope="col">{comPpm('PPM')}</th>
              </tr>
            </thead>
            <tbody>
              {tentativas.map((t, i) => (
                <tr key={t.id ?? 'atual'}>
                  <td>
                    {i + 1}ª{i === ultima ? ' (esta)' : ''}
                  </td>
                  <td>{formatarDataHora(t.data)}</td>
                  <td>{t.wpm}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </>
    );
  }

  return (
    <section className="conclusao-evolucao" aria-labelledby="conclusao-titulo-evolucao">
      <h3 className="conclusao-rotulo" id="conclusao-titulo-evolucao">
        Minha evolução nesta lição
      </h3>
      {corpo}
    </section>
  );
}

export function ConclusaoSolo({ metricas, corrigidos, recompensa, tentativas, avisos }: PropsConclusaoSolo) {
  return (
    <div className="conclusao-solo">
      {recompensa && (
        <ul className="conclusao-selos" aria-label="Recompensa">
          <Selo>+{recompensa.xpGanho} XP</Selo>
          <Selo>Nível {recompensa.nivelAtual}</Selo>
          {recompensa.subiuDeNivel && <Selo>Novo nível alcançado</Selo>}
          {recompensa.recordePessoal && <Selo>Novo recorde!</Selo>}
        </ul>
      )}
      {avisos.map((aviso) => (
        <p key={aviso} className="conclusao-aviso">
          {aviso}
        </p>
      ))}
      <div className="conclusao-grade">
        <Resumo metricas={metricas} corrigidos={corrigidos} />
        <Evolucao tentativas={tentativas} />
      </div>
    </div>
  );
}
