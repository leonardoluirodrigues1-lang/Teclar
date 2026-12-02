// Caminho.tsx — pages/solo/caminho.html
// A trilha de lições do Solo (ROTA_TRILHA_SOLO em js/config.ts; a casa do
// modo é o Início, js/solo/Lobby.tsx): as lições como pedras numa trilha,
// UM NÍVEL POR VEZ. Substitui a antiga lista agrupada (campanhas.html).
//
// Por que um nível por vez: são 76 lições em 10 níveis, e todas de uma vez
// entulham a tela. A trilha serpenteia pela largura com as pedras do nível
// e termina num troféu; as setas da faixa do topo trocam de nível.
//
// Cada pedra é uma tecla redonda com o número da lição:
//   · concluída        — face clara, estrela escura no lugar do número e
//                        uma faísca menor na quina;
//   · a próxima a fazer — face clara, ícone de teclado, anel de luz e o
//                        balão "Começar" em cima;
//   · bloqueada        — face escura e apagada, com cadeado e sem clique;
//   · ainda não feita  — face escura, número apagado: só quando o histórico
//                        falhou e não dá para saber o que já foi feito.
// Quem diz o que está bloqueado é o back (Missao.bloqueada): as lições abrem
// na ordem do percurso, e a regra vale também ao gravar a sessão.
//
// De onde vem cada dado (rotas que já existiam):
//   · campanha  — GET /solo/campanha. Sem campanha (primeira vez no Solo),
//                 a tela cria uma (POST /solo/campanha) e segue, sem passar
//                 por outra tela;
//   · lições    — GET /solo/missoes. São o conteúdo: se falharem, é erro;
//   · histórico — GET /solo/historico. Diz o que já foi feito e qual é a
//                 próxima (utils/percurso.ts, a mesma regra do dashboard).
//                 Se falhar, as pedras aparecem todas como "não feita".
//
// Na primeira vez da conta, antes da trilha, vem o tutorial (./Tutorial.tsx).
// Ele só aparece depois que os dados chegam e a campanha existe.
//
// A posição das pedras é calculada a partir do tamanho da área da trilha,
// e o tracejado entre elas a partir da posição das pedras. Isso só é
// recalculado quando essa área muda de tamanho — ao redimensionar a janela
// e ao abrir ou fechar a barra lateral, que empurra o conteúdo.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, filaSessoes, mensagemDaFalha } from '../nucleo/api.js';
import { sessao } from '../nucleo/sessao.js';
import { guarda } from '../nucleo/guarda.js';
import type { Missao, SessaoSolo } from '../nucleo/tipos.js';
import { desembrulhar } from '../componentes/listaExercicios.js';
import { PainelErro } from '../componentes/PainelErro.js';
import { Moldura } from '../componentes/Moldura.js';
import { Estrela } from '../componentes/Estrela.js';
import { Tutorial } from './Tutorial.js';
import {
  agruparPorNivel,
  ordemDoPercurso,
  progressoDoPercurso,
  type GrupoDoPercurso,
  type ProgressoDoPercurso,
} from '../utils/percurso.js';
import { ativarSaidaAoNavegar } from '../utils/movimento.js';
import { useEstrelasNovas } from '../utils/estrelasJaVistas.js';
import { IconeCadeado, IconeTeclado } from '../componentes/IconesDoTutorial.js';
import { AvisoBloqueada } from '../componentes/AvisoBloqueada.js';

// Os dez nomes de nível. A listagem manda só o número do nível; se um
// nível novo aparecer sem nome aqui, a faixa escreve só "Nível N".
const NOMES_DE_NIVEL: Record<number, string> = {
  1: 'Linha-guia',
  2: 'Fileiras e pontuação',
  3: 'Vocabulário real',
  4: 'Maiúsculas e frases',
  5: 'Números e valores',
  6: 'Símbolos e código',
  7: 'Texto profissional',
  8: 'Pangramas e acentuação',
  9: 'Parágrafos corporativos',
  10: 'Textos longos',
};

const MENSAGENS = {
  CONEXAO: 'Não foi possível conectar ao servidor.',
  PERMISSAO: 'Estas lições são da conta individual, e a sessão atual não tem acesso a elas. Entre de novo.',
  GENERICA: 'Algo deu errado. Tente de novo.',
};

// Geometria da trilha — as medidas do preview
// Em px, dentro da área da trilha. A trilha é uma senoide: vai da margem
// esquerda à direita subindo e descendo pouco mais de uma volta.

const MARGEM_ESQUERDA = 170;
const MARGEM_DIREITA = 150;
// Em tela estreita as margens encolhem junto, para sobrar lugar às pedras.
const MARGEM_MAXIMA_DA_LARGURA = 0.15;
// A área da trilha já começa abaixo da faixa do nível: a onda fica no meio.
const ALTURA_DO_MEIO = 0.5;
const AMPLITUDE_MAXIMA = 150;
const AMPLITUDE_DA_ALTURA = 0.17;
// 2.1 meias-voltas de seno: termina subindo, com o troféu fora da linha reta.
const VOLTAS_DA_ONDA = 2.1;
// O tracejado começa e termina a esta distância do centro de cada pedra,
// para não passar por baixo delas nem do anel de luz.
const RECUO_DO_TRACEJADO = 58;

interface Ponto {
  x: number;
  y: number;
}

interface Ligacao {
  x: number;
  y: number;
  comprimento: number;
  anguloGraus: number;
}

// Sem sobreposição: o centro de uma pedra fica a pelo menos esta distância
// do da vizinha (a pedra tem 88px, e sobra um respiro e um pedaço do
// tracejado). Com a barra lateral fixa, a área pode ter só ~780px.
const DISTANCIA_MINIMA = 124;
// A margem quando a onda não cabe com as margens largas: meia pedra e o anel.
const MARGEM_MINIMA = 64;
// Entre duas fileiras (no modo em fileiras): a pedra, o balão "Começar" e ar.
const ESPACO_ENTRE_FILEIRAS = 170;

// Um ponto por pedra, mais um para o troféu no fim. Se a onda cabe na
// largura com DISTANCIA_MINIMA entre as pedras, é a onda; senão, fileiras.
function pontosDaTrilha(quantos: number, largura: number, altura: number): Ponto[] {
  const passos = Math.max(1, quantos - 1);
  let esquerda = Math.min(MARGEM_ESQUERDA, largura * MARGEM_MAXIMA_DA_LARGURA);
  let direita = largura - Math.min(MARGEM_DIREITA, largura * MARGEM_MAXIMA_DA_LARGURA);
  if ((direita - esquerda) / passos < DISTANCIA_MINIMA) {
    esquerda = MARGEM_MINIMA;
    direita = largura - MARGEM_MINIMA;
  }
  if ((direita - esquerda) / passos < DISTANCIA_MINIMA) {
    return pontosEmFileiras(quantos, largura, altura);
  }

  const meio = altura * ALTURA_DO_MEIO;
  const amplitude = Math.min(AMPLITUDE_MAXIMA, altura * AMPLITUDE_DA_ALTURA);
  const pontos: Ponto[] = [];
  for (let i = 0; i < quantos; i++) {
    const t = quantos === 1 ? 0 : i / (quantos - 1);
    pontos.push({
      x: esquerda + (direita - esquerda) * t,
      y: meio + Math.sin(t * Math.PI * VOLTAS_DA_ONDA) * amplitude,
    });
  }
  return pontos;
}

// Tela estreita: as pedras em fileiras, em zigue-zague (a segunda fileira
// volta da direita para a esquerda), para o tracejado seguir a ordem.
// Cada fileira tem no máximo o que cabe com DISTANCIA_MINIMA, e as
// fileiras são equilibradas (11 pontos em 2 fileiras: 6 e 5).
function pontosEmFileiras(quantos: number, largura: number, altura: number): Ponto[] {
  const util = Math.max(0, largura - 2 * MARGEM_MINIMA);
  const cabem = Math.max(2, Math.floor(util / DISTANCIA_MINIMA) + 1);
  const fileiras = Math.ceil(quantos / cabem);
  const porFileira = Math.ceil(quantos / fileiras);
  const passo = util / (porFileira - 1);
  const espaco = Math.min(ESPACO_ENTRE_FILEIRAS, altura / fileiras);
  const topo = altura * ALTURA_DO_MEIO - (espaco * (fileiras - 1)) / 2;

  const pontos: Ponto[] = [];
  for (let i = 0; i < quantos; i++) {
    const fileira = Math.floor(i / porFileira);
    const coluna = i % porFileira;
    const daEsquerda = fileira % 2 === 0;
    pontos.push({
      x: MARGEM_MINIMA + passo * (daEsquerda ? coluna : porFileira - 1 - coluna),
      y: topo + espaco * fileira,
    });
  }
  return pontos;
}

// Um traço reto de cada ponto ao seguinte, encurtado nas duas pontas.
function ligacoesEntre(pontos: Ponto[]): Ligacao[] {
  const ligacoes: Ligacao[] = [];
  for (let i = 0; i < pontos.length - 1; i++) {
    const de = pontos[i];
    const ate = pontos[i + 1];
    const angulo = Math.atan2(ate.y - de.y, ate.x - de.x);
    const distancia = Math.hypot(ate.x - de.x, ate.y - de.y);
    ligacoes.push({
      x: de.x + Math.cos(angulo) * RECUO_DO_TRACEJADO,
      y: de.y + Math.sin(angulo) * RECUO_DO_TRACEJADO,
      comprimento: Math.max(0, distancia - RECUO_DO_TRACEJADO * 2),
      anguloGraus: (angulo * 180) / Math.PI,
    });
  }
  return ligacoes;
}

// Largura e altura de um elemento, atualizadas só quando ele muda de
// tamanho (ResizeObserver): janela redimensionada ou barra lateral abrindo
// e fechando. Nada mais dispara o recálculo da trilha.
function useTamanho(elemento: React.RefObject<HTMLElement>): { largura: number; altura: number } {
  const [tamanho, setTamanho] = useState({ largura: 0, altura: 0 });

  useEffect(() => {
    const alvo = elemento.current;
    if (!alvo) return;
    const observador = new ResizeObserver(([entrada]) => {
      setTamanho({ largura: entrada.contentRect.width, altura: entrada.contentRect.height });
    });
    observador.observe(alvo);
    return () => observador.disconnect();
  }, [elemento]);

  return tamanho;
}

// Ícones

function IconeTrofeu() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4h8v5a4 4 0 01-8 0zM8 5H5v2a3 3 0 003 3M16 5h3v2a3 3 0 01-3 3M9 20h6M12 13v7" />
    </svg>
  );
}

// Pedra

type EstadoDaPedra = 'feita' | 'proxima' | 'nova' | 'bloqueada';

const TEXTO_DO_ESTADO: Record<EstadoDaPedra, string> = {
  feita: 'concluída',
  proxima: 'a próxima a fazer',
  nova: 'ainda não feita',
  bloqueada: 'bloqueada',
};

// Sem histórico (progresso null) nada é marcado: a tela não inventa
// progresso a partir de não saber. Com tudo concluído, o percurso manda
// "repetir a última" — aí não há próxima a fazer, e nenhuma pedra acende.
function estadoDaPedra(licao: Missao, progresso: ProgressoDoPercurso | null): EstadoDaPedra {
  if (licao.bloqueada) return 'bloqueada';
  if (progresso == null) return 'nova';
  const { proxima } = progresso;
  if (!proxima.repetir && proxima.licao.exerciseId === licao.exerciseId) return 'proxima';
  if (progresso.concluidas.has(licao.exerciseId)) return 'feita';
  return 'nova';
}

function hrefDoTreino(licao: Missao): string {
  return `../treino/treino.html?${new URLSearchParams({ exercicio: licao.exerciseId })}`;
}

// O número que a pedra mostra é a POSIÇÃO da lição dentro do nível (1 a
// 10 no nível 1), não a `ordem` do banco. O material do professor faz uma
// segunda passada pelos níveis — as lições 49 a 64 voltam aos níveis 1 a
// 8 —, e com a ordem a trilha do nível 1 mostraria 01…08, 49, 50. A ordem
// e o id continuam no dado e são o que abre o treino.
// 7 -> "07": sempre com dois dígitos, como no preview.
function numeroDaPosicao(posicao: number): string {
  return String(posicao).padStart(2, '0');
}

interface PropsConteudo {
  estado: EstadoDaPedra;
  posicao: number;
  /** Concluída agora: a estrela nasce com o pulso. */
  nova: boolean;
}

// O miolo da pedra: o número (ou o teclado, na da vez). A concluída mostra
// só a estrela.
function ConteudoDaPedra({ estado, posicao, nova }: PropsConteudo) {
  if (estado === 'feita') return <Estrela tamanho={30} forma="escura" nasce={nova} />;
  if (estado === 'bloqueada') return <IconeCadeado />;
  return estado === 'proxima' ? <IconeTeclado /> : <span aria-hidden="true">{numeroDaPosicao(posicao)}</span>;
}

interface PropsPedra {
  licao: Missao;
  /** 1, 2, 3… dentro do nível. */
  posicao: number;
  /** Quantas lições o nível tem, para o rótulo dizer "3 de 8". */
  totalNoNivel: number;
  estado: EstadoDaPedra;
  ponto: Ponto;
  /** Concluída agora (ver useEstrelasNovas): as duas estrelas pulsam. */
  nova: boolean;
}

function Pedra({ licao, posicao, totalNoNivel, estado, ponto, nova }: PropsPedra) {
  // Tudo o que a pedra mostra vai no rótulo: a posição, o nível e o
  // estado. O título da lição
  // fica de fora: ele traz a ordem do banco ("Lição 49 — …"), justamente o
  // número que a pedra deixou de mostrar.
  const rotulo = `Lição ${posicao} de ${totalNoNivel} do nível ${licao.nivel}, ${TEXTO_DO_ESTADO[estado]}`;
  // Face clara: o relevo claro de css/base/luz.css.
  const classeTecla = estado === 'nova' || estado === 'bloqueada' ? 'tecla' : 'tecla tecla-clara';
  const classes = `pedra pedra-${estado} ${classeTecla}`;
  const conteudo = <ConteudoDaPedra estado={estado} posicao={posicao} nova={nova} />;

  return (
    <div className="caminho-passo" style={{ left: ponto.x, top: ponto.y }}>
      {estado === 'proxima' && (
        <>
          <span className="caminho-balao" aria-hidden="true">
            Começar
          </span>
          <span className="caminho-halo" aria-hidden="true" />
        </>
      )}
      {/* A pedra concluída troca o número pela estrela. Quem ouve não
          perde nada: o rótulo já diz a posição e "concluída". */}
      {estado === 'bloqueada' ? (
        <span className={classes} role="img" aria-label={rotulo}>
          {conteudo}
        </span>
      ) : (
        <a className={classes} href={hrefDoTreino(licao)} aria-label={rotulo}>
          {conteudo}
        </a>
      )}
      {estado === 'feita' && (
        <span className="caminho-faisca">
          <Estrela tamanho={14} nasce={nova} />
        </span>
      )}
    </div>
  );
}

// Nível: a faixa do topo e a trilha

// "8 lições" / "1 lição".
function contagemDeLicoes(quantas: number): string {
  return `${quantas} ${quantas === 1 ? 'lição' : 'lições'}`;
}

interface PropsFaixa {
  grupo: GrupoDoPercurso;
  temAnterior: boolean;
  temSeguinte: boolean;
  aoMudar: (passo: -1 | 1) => void;
}

function FaixaDoNivel({ grupo, temAnterior, temSeguinte, aoMudar }: PropsFaixa) {
  const nome = NOMES_DE_NIVEL[grupo.nivel];
  return (
    <header className="vidro caminho-faixa">
      <div>
        <p className="caminho-faixa-rotulo">
          Nível {grupo.nivel} · {contagemDeLicoes(grupo.licoes.length)}
        </p>
        {/* O h1 da tela: é o que muda quando a pessoa troca de nível. */}
        <h1 className="caminho-faixa-nome">{nome ?? `Nível ${grupo.nivel}`}</h1>
      </div>
      <div className="caminho-setas">
        <button
          type="button"
          className="caminho-seta tecla"
          onClick={() => aoMudar(-1)}
          disabled={!temAnterior}
          aria-label="Nível anterior"
        >
          <span aria-hidden="true">←</span>
        </button>
        <button
          type="button"
          className="caminho-seta tecla"
          onClick={() => aoMudar(1)}
          disabled={!temSeguinte}
          aria-label="Próximo nível"
        >
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </header>
  );
}

interface PropsTrilha {
  grupo: GrupoDoPercurso;
  progresso: ProgressoDoPercurso | null;
  ehEstrelaNova: (exerciseId: string) => boolean;
}

function Trilha({ grupo, progresso, ehEstrelaNova }: PropsTrilha) {
  const area = useRef<HTMLDivElement>(null);
  const { largura, altura } = useTamanho(area);

  // +1: o troféu do fim do nível também é um ponto da trilha.
  const pontos = useMemo(
    () => pontosDaTrilha(grupo.licoes.length + 1, largura, altura),
    [grupo.licoes.length, largura, altura]
  );
  const ligacoes = useMemo(() => ligacoesEntre(pontos), [pontos]);
  const pontoDoTrofeu = pontos[pontos.length - 1];

  return (
    <div className="caminho-trilha" ref={area}>
      {/* Antes da primeira medida a área ainda não tem tamanho: não
          desenha nada, em vez de empilhar tudo no canto por um quadro. */}
      {largura > 0 && (
        <>
          {ligacoes.map((ligacao, i) => (
            <span
              key={i}
              className="caminho-ligacao"
              aria-hidden="true"
              style={{
                left: ligacao.x,
                top: ligacao.y,
                width: ligacao.comprimento,
                transform: `rotate(${ligacao.anguloGraus}deg)`,
              }}
            />
          ))}
          {/* <ol>: as lições do nível são uma sequência, e o leitor de tela
              diz quantas são. A ordem do DOM é a do percurso, então o Tab
              anda pela trilha da primeira pedra à última. */}
          <ol className="caminho-pedras" aria-label={`Lições do nível ${grupo.nivel}`}>
            {grupo.licoes.map((licao, i) => {
              const estado = estadoDaPedra(licao, progresso);
              return (
                <li key={licao.exerciseId}>
                  <Pedra
                    licao={licao}
                    posicao={i + 1}
                    totalNoNivel={grupo.licoes.length}
                    estado={estado}
                    ponto={pontos[i]}
                    nova={estado === 'feita' && ehEstrelaNova(licao.exerciseId)}
                  />
                </li>
              );
            })}
          </ol>
          <div className="caminho-passo" style={{ left: pontoDoTrofeu.x, top: pontoDoTrofeu.y }}>
            <span className="pedra pedra-trofeu tecla" role="img" aria-label={`Fim do nível ${grupo.nivel}`}>
              <IconeTrofeu />
            </span>
          </div>
        </>
      )}
    </div>
  );
}

// Estado da tela

type Carga =
  | { estado: 'carregando' }
  | { estado: 'erro'; mensagem: string }
  // sessoes null = o histórico falhou; a trilha abre sem marcas.
  | { estado: 'pronto'; licoes: Missao[]; sessoes: SessaoSolo[] | null };

// O nível que a tela abre: o da próxima lição a fazer. Sem histórico, o
// primeiro.
function indiceInicial(grupos: GrupoDoPercurso[], progresso: ProgressoDoPercurso | null): number {
  if (progresso == null) return 0;
  const indice = grupos.findIndex((g) => g.nivel === progresso.proxima.licao.nivel);
  return Math.max(0, indice);
}

function Caminho() {
  const [carga, setCarga] = useState<Carga>({ estado: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  // null até os dados chegarem: aí vira o nível da próxima lição, e dali em
  // diante só as setas mudam.
  const [indiceDoNivel, setIndiceDoNivel] = useState<number | null>(null);
  // Lido uma vez ao abrir a tela; quem termina ou pula o tutorial vira
  // false aqui e grava a marca na sessão.
  const [mostrarTutorial, setMostrarTutorial] = useState(() => !sessao.tutorialVisto('solo'));

  function terminarTutorial() {
    sessao.marcarTutorialVisto('solo');
    setMostrarTutorial(false);
  }

  useEffect(() => {
    let cancelado = false;

    async function carregar() {
      setCarga({ estado: 'carregando' });
      // Antes da lista: a sessão feita sem rede pode liberar a próxima lição.
      // Se falhar, a lista abre do mesmo jeito e tenta de novo na próxima vez.
      await filaSessoes.sincronizar().catch(console.error);
      if (cancelado) return;
      try {
        // A campanha ANTES do resto: sem ela, o back responde 404 às missões
        // e ao histórico (são da campanha do token). Primeira vez no Solo:
        // cria aqui mesmo. O POST é idempotente (quem já tem recebe a que
        // existe), então duas abas ao mesmo tempo não criam duas.
        //
        // Quem já tem campanha (o login traz o id dela) pede as listas junto
        // com a campanha: uma espera em vez de duas.
        const pedirListas = () =>
          Promise.all([
            api.solo.missoes().then((m) => desembrulhar<Missao>(m)),
            api.solo
              .historico()
              .then((h) => desembrulhar<SessaoSolo>(h))
              .catch((falha) => {
                console.error(falha);
                return null;
              }),
          ]);
        const adiantadas = sessao.campanhaAtiva() ? pedirListas() : null;
        // O id guardado pode ser velho (campanha apagada): aí as listas
        // adiantadas levam 404 e são descartadas, sem erro solto no console.
        adiantadas?.catch(() => {});
        const existente = await api.solo.campanhaAtual();
        const campanha = existente ?? (await api.solo.criarCampanha());
        if (cancelado) return;

        const [licoes, sessoes] = await (existente && adiantadas ? adiantadas : pedirListas());
        if (cancelado) return;
        // O treino lê o id da campanha da sessão (ver sessao.campanhaAtiva).
        sessao.atualizarUsuario({ campanhaAtiva: campanha.campanhaId });
        setCarga({ estado: 'pronto', licoes, sessoes });
      } catch (excecao) {
        if (!cancelado) setCarga({ estado: 'erro', mensagem: mensagemDaFalha(excecao, MENSAGENS) });
      }
    }

    carregar();
    return () => {
      cancelado = true;
    };
  }, [tentativa]);

  useEffect(() => filaSessoes.aoVoltarARede(() => setTentativa((n) => n + 1)), []);

  const pronto = carga.estado === 'pronto' ? carga : null;
  const grupos = useMemo(() => agruparPorNivel(pronto?.licoes ?? []), [pronto?.licoes]);
  const progresso = useMemo(() => {
    if (!pronto?.sessoes) return null;
    return progressoDoPercurso(ordemDoPercurso(pronto.licoes), pronto.sessoes);
  }, [pronto]);
  // As lições concluídas são as estrelas da tela: a que não estava na
  // última visita nasce com o pulso.
  const ehEstrelaNova = useEstrelasNovas('caminho', progresso ? [...progresso.concluidas] : null);

  useEffect(() => {
    if (indiceDoNivel == null && grupos.length > 0) {
      setIndiceDoNivel(indiceInicial(grupos, progresso));
    }
  }, [grupos, progresso, indiceDoNivel]);

  function mudarNivel(passo: -1 | 1) {
    setIndiceDoNivel((atual) => Math.max(0, Math.min(grupos.length - 1, (atual ?? 0) + passo)));
  }

  function renderizarCorpo() {
    if (carga.estado === 'carregando') {
      return <div className="vidro caminho-faixa caminho-faixa-esqueleto" aria-hidden="true" />;
    }

    if (carga.estado === 'erro') {
      return (
        <div className="caminho-aviso">
          <PainelErro
            titulo="Não foi possível carregar o caminho"
            texto={carga.mensagem}
            aoTentarDeNovo={() => setTentativa((n) => n + 1)}
          />
        </div>
      );
    }

    if (mostrarTutorial) {
      return <Tutorial aoTerminar={terminarTutorial} />;
    }

    if (grupos.length === 0 || indiceDoNivel == null) {
      return <p className="caminho-aviso estado">Nenhuma lição disponível por enquanto.</p>;
    }

    const grupo = grupos[indiceDoNivel];
    // Faixa e trilha empilhadas: a trilha começa onde a faixa termina, então
    // as pedras nunca ficam atrás dela, em qualquer largura (ver solo.css).
    return (
      <div className="caminho-nivel">
        <FaixaDoNivel
          grupo={grupo}
          temAnterior={indiceDoNivel > 0}
          temSeguinte={indiceDoNivel < grupos.length - 1}
          aoMudar={mudarNivel}
        />
        <Trilha grupo={grupo} progresso={progresso} ehEstrelaNova={ehEstrelaNova} />
      </div>
    );
  }

  return (
    <Moldura ativo="caminho" esconderMenu={mostrarTutorial && carga.estado === 'pronto'}>
      <main className="caminho">
        <AvisoBloqueada />
        {renderizarCorpo()}
      </main>
    </Moldura>
  );
}

// Montagem — guarda primeiro, React depois

// Guarda de conta (e grava o modo solo). Devolveu null, redirecionou: a
// tela para aqui. Quem não tem campanha ganha uma no carregar(), depois de
// o back responder — a sessão local não sabe disso logo depois do login.
const usuario = guarda.soConta('solo');

if (usuario) {
  guarda.aplicarMundo();
  ativarSaidaAoNavegar();
  createRoot(document.getElementById('raiz')).render(<Caminho />);
}
