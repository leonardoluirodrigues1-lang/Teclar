// ImportacaoDeAlunos.tsx — os lugares em que o professor cadastra alunos:
//   ModalCriarTurma      Minhas turmas › "Criar turma" (nome, ano e semestre:
//                        a turma nasce vazia) e "Criar turma com CSV" (o
//                        mesmo formulário + o arquivo). Com CSV, cria a turma
//                        e importa as linhas válidas; se a importação falhar,
//                        tenta de novo na turma já criada.
//   ModalImportarAlunos  Alunos › "Importar alunos por CSV" de uma turma
//                        existente: a turma aberta é o destino.
//   ModalAdicionarAluno  Alunos › "Adicionar aluno": um nome, sem CSV.
// Os dois de CSV usam o mesmo leitor (utils/listaDeAlunos.ts), a mesma prévia
// (CampoDaLista) e o mesmo resultado (ResultadoDaImportacao), com os
// códigos de acesso dos novos para copiar ou imprimir. Quem cria a matrícula
// e gera o código é o back; os códigos ficam sempre na aba Alunos.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api } from '../nucleo/api.js';
import type { Aluno, ErroDaApi, ResultadoImportacao, Turma } from '../nucleo/tipos.js';
import type { Toasts } from '../componentes/toast.js';
import { Modal, type AcaoModal } from '../componentes/ModalReact.js';
import { baixarCsv, decodificarCsv, slug } from '../utils/csv.js';
import { lerListaDeAlunos, modeloDaLista, nomesParaImportar, type LeituraDaLista, type TurmaDeDestino } from '../utils/listaDeAlunos.js';
import { copiarComAviso } from '../utils/copiar.js';
import { imprimirCodigos } from '../utils/imprimirCodigos.js';
import { validarNome, validarNomeTurma } from '../utils/validacao.js';
import { mensagemDaFalha } from './modaisDaTurma.js';

// --- O arquivo e a prévia ----------------------------------------------------

/** O arquivo escolhido e a leitura dele para o destino de agora. */
function useListaDeAlunos(destino: TurmaDeDestino, jaNaTurma: readonly string[]) {
  const [arquivo, setArquivo] = useState<{ nome: string; texto: string } | null>(null);
  // Lido de novo quando o destino muda: no "Criar turma", o professor pode
  // escolher o arquivo antes de terminar de digitar o nome ou o ano.
  const leitura = useMemo(
    () => (arquivo ? lerListaDeAlunos(arquivo.texto, destino, jaNaTurma) : null),
    [arquivo, destino.nome, destino.ano, jaNaTurma]
  );
  // Vão para o back as linhas sem problema, inclusive as de quem já está na
  // turma: o back as devolve em "Já estavam na turma", sem duplicar ninguém.
  const nomes = leitura ? nomesParaImportar(leitura.linhas) : [];
  const linhas = leitura?.linhas ?? [];
  const contagem = {
    novos: linhas.filter((l) => l.problema === null && l.aviso === null).length,
    jaNaTurma: linhas.filter((l) => l.problema === null && l.aviso !== null).length,
    comProblema: linhas.filter((l) => l.problema !== null).length,
  };
  return {
    arquivo,
    leitura,
    nomes,
    contagem,
    async escolher(escolhido: File | undefined) {
      setArquivo(escolhido ? { nome: escolhido.name, texto: decodificarCsv(await escolhido.arrayBuffer()) } : null);
    },
    tirar: () => setArquivo(null),
  };
}

type Lista = ReturnType<typeof useListaDeAlunos>;

function descreverDestino(destino: TurmaDeDestino): string {
  const nome = destino.nome.trim() || 'turma sem nome';
  return destino.ano === null ? nome : `${nome} · ${destino.ano}`;
}

function CampoDaLista({ lista, destino, desativado }: { lista: Lista; destino: TurmaDeDestino; desativado: boolean }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { leitura } = lista;

  return (
    <div className="importacao">
      <p className="importacao-titulo">Importar alunos por CSV</p>
      <p className="ajuda-campo" id={`${id}-dica`}>
        Colunas nome_aluno, ano_turma e nome_turma. O ano e o nome da turma servem para conferir se a linha é desta turma.
      </p>
      <div className="importacao-acoes">
        {/* O input nativo fica fora da vista (sr-only), mas continua no Tab e no
            leitor de tela; quem aparece é o <label>, com cara de botão. */}
        <input
          type="file"
          className="sr-only"
          id={`${id}-arquivo`}
          ref={input}
          accept=".csv,text/csv,text/plain"
          aria-describedby={`${id}-dica ${id}-escolhido`}
          disabled={desativado}
          onChange={(evento) => lista.escolher(evento.target.files?.[0])}
        />
        <label htmlFor={`${id}-arquivo`} className="btn btn-vidro vidro tecla btn-pequeno importacao-escolher">
          {lista.arquivo ? 'Trocar arquivo CSV' : 'Escolher arquivo CSV'}
        </label>
        <span className="importacao-arquivo" id={`${id}-escolhido`}>
          {lista.arquivo ? lista.arquivo.nome : 'Nenhum arquivo escolhido'}
        </span>
        <button
          type="button"
          className="btn btn-vidro vidro tecla btn-pequeno"
          disabled={desativado}
          onClick={() => baixarCsv(`modelo-alunos-${slug(destino.nome)}.csv`, modeloDaLista(destino))}
        >
          Baixar modelo
        </button>
        {lista.arquivo && (
          <button
            type="button"
            className="btn btn-vidro vidro tecla btn-pequeno"
            disabled={desativado}
            onClick={() => {
              lista.tirar();
              if (input.current) input.current.value = '';
            }}
          >
            Tirar arquivo
          </button>
        )}
      </div>

      {leitura && <PreviaDaLista leitura={leitura} destino={destino} contagem={lista.contagem} />}
    </div>
  );
}

function PreviaDaLista({
  leitura,
  destino,
  contagem,
}: {
  leitura: LeituraDaLista;
  destino: TurmaDeDestino;
  contagem: Lista['contagem'];
}) {
  if (leitura.erro) {
    return (
      <p className="erro-campo" role="alert">
        {leitura.erro}
      </p>
    );
  }
  return (
    <div className="importacao-previa">
      <p>
        Turma de destino: <strong>{descreverDestino(destino)}</strong>
      </p>
      <p aria-live="polite">
        {porExtenso(contagem.novos, 'novo', 'novos')} para importar,{' '}
        {contagem.jaNaTurma === 1 ? '1 já está na turma' : `${contagem.jaNaTurma} já estão na turma`},{' '}
        {porExtenso(contagem.comProblema, 'linha com problema', 'linhas com problema')}.
      </p>
      {leitura.linhas.length > 0 && (
        <ul className="importacao-linhas">
          {leitura.linhas.map((l) => (
            <li key={l.linha} className={l.problema ? 'importacao-linha-erro' : undefined}>
              <span className="importacao-numero">Linha {l.linha}</span> <strong>{l.nome}</strong>
              {l.problema && <span className="importacao-motivo">{l.problema}</span>}
              {l.aviso && <span className="importacao-motivo importacao-aviso">{l.aviso}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- O resultado -------------------------------------------------------------

/** As linhas que a prévia já recusou, para entrarem em "Linhas com erro". */
type Recusadas = { linha: number; nome: string; problema: string }[];

function recusadasDa(leitura: LeituraDaLista | null): Recusadas {
  return leitura ? leitura.linhas.filter((l) => l.problema !== null).map((l) => ({ ...l, problema: l.problema as string })) : [];
}

export function ResultadoDaImportacao({
  nomeDaTurma,
  resultado,
  recusadas,
  toasts,
}: {
  nomeDaTurma: string;
  resultado: ResultadoImportacao;
  recusadas: Recusadas;
  toasts: Toasts;
}) {
  const { adicionados, jaEstavam, falhas } = resultado;
  const erros = recusadas.length + falhas.length;
  const todos = adicionados.map((a) => `${a.nome}: ${a.codigo}`).join('\n');

  return (
    <div className="importacao-resultado">
      <section aria-labelledby="titulo-adicionados">
        <h3 id="titulo-adicionados">Adicionados ({adicionados.length})</h3>
        {adicionados.length > 0 ? (
          <>
            <p>
              Cada aluno entra com o próprio código. Entregue a cada um o dele: os códigos ficam sempre na aba Alunos, na
              coluna Código, se precisar de novo.
            </p>
            <div className="importacao-acoes">
              <button
                type="button"
                className="btn btn-vidro vidro tecla btn-pequeno"
                onClick={() => {
                  if (!imprimirCodigos(nomeDaTurma, adicionados)) toasts.mostrar('O navegador bloqueou a janela de impressão');
                }}
              >
                Imprimir códigos
              </button>
              <button type="button" className="btn btn-vidro vidro tecla btn-pequeno" onClick={() => copiarComAviso(todos, toasts, 'Códigos copiados')}>
                Copiar todos
              </button>
            </div>
            <ul className="importacao-codigos">
              {adicionados.map((a) => (
                <li key={a.id}>
                  <span>{a.nome}</span>
                  <strong className="col-mono">{a.codigo}</strong>
                  <button
                    type="button"
                    className="btn btn-vidro vidro tecla btn-pequeno"
                    aria-label={`Copiar o código de ${a.nome}`}
                    onClick={() => copiarComAviso(a.codigo, toasts, `Código de ${a.nome} copiado`)}
                  >
                    Copiar
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>Nenhum aluno novo.</p>
        )}
      </section>

      {jaEstavam.length > 0 && (
        <section aria-labelledby="titulo-ja-estavam">
          <h3 id="titulo-ja-estavam">Já estavam na turma ({jaEstavam.length})</h3>
          <p>
            Continuam com a matrícula, o código e o histórico de antes. Se algum for outra pessoa com o mesmo nome, importe de
            novo com o sobrenome.
          </p>
          <ul className="importacao-linhas">
            {jaEstavam.map((nome) => (
              <li key={nome}>{nome}</li>
            ))}
          </ul>
        </section>
      )}

      {erros > 0 && (
        <section aria-labelledby="titulo-linhas-com-erro">
          <h3 id="titulo-linhas-com-erro">Linhas com erro ({erros})</h3>
          <p>Não entraram. Corrija no arquivo e importe de novo: quem já entrou não é duplicado.</p>
          <ul className="importacao-linhas">
            {recusadas.map((l) => (
              <li key={`linha-${l.linha}`} className="importacao-linha-erro">
                <span className="importacao-numero">Linha {l.linha}</span> <strong>{l.nome}</strong>
                <span className="importacao-motivo">{l.problema}</span>
              </li>
            ))}
            {falhas.map((f, i) => (
              <li key={`falha-${i}`} className="importacao-linha-erro">
                <strong>{f.nome}</strong>
                <span className="importacao-motivo">{f.motivo}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// --- Alunos › Importar alunos por CSV (turma existente) ----------------------

const SEM_NOMES: readonly string[] = [];

export function ModalImportarAlunos({
  turma,
  jaNaTurma,
  toasts,
  aoImportar,
  aoFechar,
}: {
  turma: Turma;
  jaNaTurma: readonly string[];
  toasts: Toasts;
  /** Depois de importar: a tela busca a lista de alunos de novo. */
  aoImportar: () => void;
  aoFechar: () => void;
}) {
  const destino = useMemo<TurmaDeDestino>(() => ({ nome: turma.nome ?? '', ano: turma.ano ?? null }), [turma.nome, turma.ano]);
  const lista = useListaDeAlunos(destino, jaNaTurma);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);

  // Sem ninguém novo não há o que importar (reimportar a mesma lista não muda nada).
  const novos = lista.contagem.novos;

  async function importar() {
    if (ocupado || novos === 0) return;
    setOcupado(true);
    setErro(null);
    try {
      setResultado(await api.alunos.importar(turma.id, lista.nomes));
      aoImportar();
    } catch (excecao) {
      // Importar de novo não duplica ninguém: o mesmo botão é o "tentar de novo".
      setErro(mensagemDaFalha(excecao));
    } finally {
      setOcupado(false);
    }
  }

  const acoes: AcaoModal[] = resultado
    ? [{ rotulo: 'Pronto', principal: true }]
    : [
        {
          rotulo: ocupado ? 'Importando…' : `Importar ${porExtenso(novos, 'novo', 'novos')}`,
          principal: true,
          fecha: false,
          aoClicar: importar,
          disabled: ocupado || novos === 0,
        },
        { rotulo: 'Cancelar', disabled: ocupado },
      ];

  return (
    <Modal
      eyebrow={turma.nome ?? 'Turma'}
      titulo={resultado ? 'Resultado da importação' : 'Importar alunos por CSV'}
      acoes={acoes}
      rolaPorDentro
      aoFechar={aoFechar}
    >
      {resultado ? (
        <ResultadoDaImportacao nomeDaTurma={turma.nome ?? ''} resultado={resultado} recusadas={recusadasDa(lista.leitura)} toasts={toasts} />
      ) : (
        <>
          <CampoDaLista lista={lista} destino={destino} desativado={ocupado} />
          <p className="erro-campo" aria-live="polite">
            {erro}
          </p>
        </>
      )}
    </Modal>
  );
}

// --- Alunos › Adicionar aluno (um só, sem CSV) -------------------------------

// Pelo status, não pelo texto do servidor (o mesmo critério de mensagemDaFalha).
const NOME_JA_NA_TURMA = 'Já existe um aluno com esse nome nesta turma. Se for outra pessoa, acrescente o sobrenome.';

export function ModalAdicionarAluno({
  turma,
  toasts,
  aoAdicionar,
  aoFechar,
}: {
  turma: Turma;
  toasts: Toasts;
  /** O aluno novo, já com o código: a tela põe na lista (coluna Código). */
  aoAdicionar: (aluno: Aluno) => void;
  aoFechar: () => void;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  // Depois de adicionar, o mesmo modal mostra o código do aluno novo.
  const [adicionado, setAdicionado] = useState<Aluno | null>(null);
  // O campo sai da tela junto com o formulário: o foco vai para o "Pronto",
  // e não se perde no fundo da página.
  useEffect(() => {
    if (adicionado) document.querySelector<HTMLElement>('.modal-overlay .modal-botao-solido')?.focus();
  }, [adicionado]);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  // Uma requisição por vez: o ref é a trava síncrona; o estado, o que o botão mostra.
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);

  const problemaNoNome = (texto: string) => (texto.trim() === '' ? 'Informe o nome do aluno.' : validarNome(texto));

  async function adicionar() {
    if (enviando.current) return;
    const problema = problemaNoNome(nome);
    if (problema) {
      setErro(problema);
      campo.current?.focus();
      return;
    }
    enviando.current = true;
    setOcupado(true);
    try {
      const aluno = await api.alunos.adicionar(turma.id, nome.trim());
      setAdicionado(aluno);
      aoAdicionar(aluno);
    } catch (excecao) {
      // O nome digitado fica, com o erro embaixo dele.
      setErro((excecao as ErroDaApi | null)?.status === 409 ? NOME_JA_NA_TURMA : mensagemDaFalha(excecao));
      campo.current?.focus();
      enviando.current = false;
      setOcupado(false);
    }
  }

  if (adicionado) {
    const codigo = adicionado.codigo ?? '';
    return (
      <Modal
        eyebrow={adicionado.nome}
        titulo="Código de acesso"
        acoes={[
          { rotulo: 'Copiar', fecha: false, aoClicar: () => copiarComAviso(codigo, toasts, 'Código copiado') },
          {
            rotulo: 'Imprimir',
            fecha: false,
            aoClicar: () => {
              if (!imprimirCodigos(turma.nome ?? '', [{ nome: adicionado.nome, codigo }])) toasts.mostrar('O navegador bloqueou a janela de impressão');
            },
          },
          { rotulo: 'Pronto', principal: true },
        ]}
        aoFechar={aoFechar}
      >
        <p className="senha-provisoria col-mono">{codigo}</p>
        <p>
          {adicionado.nome} entra com este código em "Sou aluno", agora e nas próximas vezes. Ele fica sempre na coluna Código
          da aba Alunos.
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      eyebrow={turma.nome ?? 'Turma'}
      titulo="Adicionar aluno"
      acoes={[
        { rotulo: ocupado ? 'Adicionando…' : 'Adicionar aluno', principal: true, fecha: false, aoClicar: adicionar, disabled: ocupado },
        { rotulo: 'Cancelar', disabled: ocupado },
      ]}
      aoAbrir={() => campo.current?.focus()}
      aoFechar={aoFechar}
    >
      <form
        className="campo-modal"
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          adicionar();
        }}
      >
        <label htmlFor={`${id}-nome`}>Nome do aluno</label>
        <input
          type="text"
          id={`${id}-nome`}
          ref={campo}
          value={nome}
          maxLength={150}
          autoComplete="off"
          aria-describedby={`${id}-erro ${id}-dica`}
          aria-invalid={Boolean(erro)}
          // readOnly, e não disabled: o foco fica no campo enquanto envia e
          // volta para ele se o servidor recusar o nome.
          readOnly={ocupado}
          onChange={(evento) => setNome(evento.target.value)}
          onBlur={() => nome !== '' && setErro(problemaNoNome(nome))}
        />
        <p className="erro-campo" id={`${id}-erro`} aria-live="polite">
          {erro}
        </p>
        <p className="ajuda-campo" id={`${id}-dica`}>
          O aluno entra como "Aguardando primeiro acesso", com o próprio código de acesso.
        </p>
      </form>
    </Modal>
  );
}

// --- Minhas turmas › Criar turma ---------------------------------------------

type Etapa =
  | { tipo: 'formulario' }
  // A turma existe; a importação, se houve arquivo, deu certo (ou não havia).
  | { tipo: 'pronta'; turma: Turma; resultado: ResultadoImportacao | null }
  // A turma existe, mas a importação falhou: tenta de novo nela.
  | { tipo: 'falhou'; turma: Turma; mensagem: string };

export function ModalCriarTurma({
  comCsv,
  toasts,
  aoCriar,
  aoFechar,
}: {
  /** true: "Criar turma com CSV", com a importação; false: só a turma. */
  comCsv: boolean;
  toasts: Toasts;
  /** A turma nova, para a grade mostrar já (antes da importação acabar). */
  aoCriar: (turma: Turma) => void;
  aoFechar: () => void;
}) {
  const id = useId();
  const campoNome = useRef<HTMLInputElement>(null);
  const campoAno = useRef<HTMLInputElement>(null);

  const [nome, setNome] = useState('');
  const [ano, setAno] = useState(() => String(new Date().getFullYear()));
  // Começa no semestre do calendário (jan–jun = 1º); o professor troca se preciso.
  const [semestre, setSemestre] = useState<1 | 2>(() => (new Date().getMonth() < 6 ? 1 : 2));
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [erroAno, setErroAno] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>({ tipo: 'formulario' });
  // Uma requisição por vez: o ref é a trava síncrona; o estado, o que o botão mostra.
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);

  const anoNumero = anoDoCampo(ano);
  const destino = useMemo<TurmaDeDestino>(() => ({ nome, ano: anoNumero ?? null }), [nome, anoNumero]);
  const lista = useListaDeAlunos(destino, SEM_NOMES);

  async function importarNa(turma: Turma) {
    try {
      const resultado = lista.nomes.length > 0 ? await api.alunos.importar(turma.id, lista.nomes) : null;
      setEtapa({ tipo: 'pronta', turma, resultado });
    } catch (excecao) {
      setEtapa({ tipo: 'falhou', turma, mensagem: mensagemDaFalha(excecao) });
    }
  }

  async function criar() {
    if (enviando.current) return;
    const problemaNoNome = validarNomeTurma(nome);
    const problemaNoAno = anoNumero === undefined ? 'Informe o ano com 4 números, ex.: 2026.' : null;
    setErroNome(problemaNoNome);
    setErroAno(problemaNoAno);
    if (problemaNoNome || problemaNoAno) {
      (problemaNoNome ? campoNome : campoAno).current?.focus();
      return;
    }

    enviando.current = true;
    setOcupado(true);
    try {
      const turma = await api.turmas.criar(nome.trim(), semestre, anoNumero ?? undefined);
      aoCriar(turma);
      await importarNa(turma);
    } catch (excecao) {
      // A turma não foi criada: o erro fica embaixo do nome, e nada se perde.
      setErroNome(mensagemDaFalha(excecao));
      campoNome.current?.focus();
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  async function tentarDeNovo(turma: Turma) {
    if (enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    await importarNa(turma);
    enviando.current = false;
    setOcupado(false);
  }

  const hrefDaTurma = (turma: Turma) => `turma.html?${new URLSearchParams({ turma: turma.id, aba: 'alunos' })}`;

  let acoes: AcaoModal[];
  let conteudo;
  if (etapa.tipo === 'formulario') {
    acoes = [
      { rotulo: ocupado ? 'Criando…' : 'Criar turma', principal: true, fecha: false, aoClicar: criar, disabled: ocupado },
      { rotulo: 'Cancelar', disabled: ocupado },
    ];
    conteudo = (
      <form
        className="campo-modal"
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          criar();
        }}
      >
        <label htmlFor={`${id}-nome`}>Nome da turma</label>
        <input
          type="text"
          id={`${id}-nome`}
          ref={campoNome}
          value={nome}
          maxLength={100}
          autoComplete="off"
          aria-describedby={`${id}-erro-nome`}
          aria-invalid={Boolean(erroNome)}
          disabled={ocupado}
          onChange={(evento) => setNome(evento.target.value)}
          onBlur={() => nome !== '' && setErroNome(validarNomeTurma(nome))}
        />
        <p className="erro-campo" id={`${id}-erro-nome`} aria-live="polite">
          {erroNome}
        </p>

        <label htmlFor={`${id}-ano`}>Ano</label>
        <input
          type="text"
          inputMode="numeric"
          id={`${id}-ano`}
          ref={campoAno}
          value={ano}
          maxLength={4}
          autoComplete="off"
          aria-describedby={`${id}-erro-ano`}
          aria-invalid={Boolean(erroAno)}
          disabled={ocupado}
          onChange={(evento) => setAno(evento.target.value)}
        />
        <p className="erro-campo" id={`${id}-erro-ano`} aria-live="polite">
          {erroAno}
        </p>

        <label htmlFor={`${id}-semestre`}>Semestre</label>
        <select id={`${id}-semestre`} value={semestre} disabled={ocupado} onChange={(evento) => setSemestre(evento.target.value === '2' ? 2 : 1)}>
          <option value="1">1º semestre</option>
          <option value="2">2º semestre</option>
        </select>

        {comCsv && (
          <>
            <CampoDaLista lista={lista} destino={destino} desativado={ocupado} />
            <p className="ajuda-campo">Sem arquivo, a turma nasce vazia: dá para importar depois, na aba Alunos.</p>
          </>
        )}
      </form>
    );
  } else if (etapa.tipo === 'falhou') {
    const { turma } = etapa;
    acoes = [
      { rotulo: ocupado ? 'Importando…' : 'Tentar de novo', principal: true, fecha: false, aoClicar: () => tentarDeNovo(turma), disabled: ocupado },
      { rotulo: 'Fechar', disabled: ocupado },
    ];
    conteudo = (
      <div>
        <p>A turma foi criada, mas os alunos não foram importados.</p>
        <p className="erro-campo" role="alert">
          {etapa.mensagem}
        </p>
        <p>Tente de novo agora: a importação vai para esta mesma turma.</p>
      </div>
    );
  } else {
    const { turma, resultado } = etapa;
    acoes = [
      { rotulo: 'Abrir a turma', principal: true, aoClicar: () => location.assign(hrefDaTurma(turma)) },
      { rotulo: 'Fechar' },
    ];
    conteudo = resultado ? (
      <ResultadoDaImportacao nomeDaTurma={turma.nome ?? ''} resultado={resultado} recusadas={recusadasDa(lista.leitura)} toasts={toasts} />
    ) : (
      <p>Turma criada sem alunos. Para cadastrar, use Adicionar aluno ou Importar alunos por CSV na aba Alunos da turma.</p>
    );
  }

  return (
    <Modal
      eyebrow={etapa.tipo === 'formulario' ? 'Nova turma' : 'Turma criada'}
      titulo={etapa.tipo === 'formulario' ? (comCsv ? 'Criar turma com CSV' : 'Criar turma') : etapa.turma.nome ?? 'Turma'}
      acoes={acoes}
      rolaPorDentro
      aoAbrir={() => campoNome.current?.focus()}
      aoFechar={aoFechar}
    >
      {conteudo}
    </Modal>
  );
}

// "2026" -> 2026; em branco -> null (turma sem ano); outra coisa -> undefined (erro).
function anoDoCampo(texto: string): number | null | undefined {
  const limpo = texto.trim();
  if (limpo === '') return null;
  return /^\d{4}$/.test(limpo) ? Number(limpo) : undefined;
}

// "1 aluno", "28 alunos", "0 alunos".
function porExtenso(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}
