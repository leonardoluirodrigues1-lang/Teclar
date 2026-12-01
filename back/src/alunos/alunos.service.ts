// A regra do grupo "Alunos (professor)" do CONTRATO-API.md: o professor
// administrando a lista de UMA turma dele.
//   GET    /turmas/:turmaId/alunos                         a lista, com agregados
//   POST   /turmas/:turmaId/alunos                         matricula UM aluno (Adicionar aluno), com o código dele
//   POST   /turmas/:turmaId/alunos/importar                matricula os nomes do CSV, cada um com o seu código
//   DELETE /turmas/:turmaId/alunos/:alunoId                remove a matrícula (e leva as sessões)
//   POST   /turmas/:turmaId/alunos/:alunoId/codigo         emite (ou troca) o código de acesso
//   GET    /turmas/:turmaId/alunos/:alunoId/desempenho     agregados e sessões
//
// A turma tem de ser da conta do token (senão 404). O :alunoId é o
// aluno-ALVO, e só vale dentro da :turmaId: aluno de outra turma, mesmo da
// mesma conta, é 404. Quem pede continua saindo do token.
import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { professorDoToken, recusarProfessorIdNoCorpo } from '../autenticacao/professor-do-token.js';
import { abrirCodigo, gerarCodigoDeAcesso } from '../autenticacao/codigo-de-acesso.js';
import type { Identidade } from '../autenticacao/token.js';
import { BancoService } from '../banco/banco.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { diaDe } from '../sessoes/dias-seguidos.js';
import { arredondarOuNull, mediaInteira, sessaoNaForma } from '../sessoes/sessao-escola.js';
import type { Sessao } from '../sessoes/sessao-escola.js';
import { turmaDaConta } from '../turmas/turma-da-conta.js';
import { temCaractereDeControle } from '../texto-limpo.js';
import { dadosInvalidos } from '../dados-invalidos.js';
import { semFoto, type ImagemDaFoto } from '../foto.js';
import { webpComoDataUrl } from '../imagem-webp.js';

// O corpo do importar como chega: tudo unknown, vem da rede.
export interface CorpoDaImportacao {
  nomes?: unknown;
  professorId?: unknown;
}

// O corpo do "Adicionar aluno": um nome só.
export interface CorpoDoAlunoNovo {
  nome?: unknown;
  professorId?: unknown;
}

// Um aluno na forma do tipo Aluno do front (js/nucleo/tipos.ts). As rotas
// daqui são só do professor responsável pela turma (turmaDaConta), e só
// ele recebe o código em texto.
export interface Aluno {
  id: string;
  nome: string;
  /** A data da matrícula (DataMatricula), só o dia. */
  entrouEm: string;
  /** Ainda não entrou com o código: "Aguardando primeiro acesso". */
  aguardandoPrimeiroAcesso: boolean;
  temCodigo: boolean;
  /** O código em texto, aberto do TokenCifrado. null: sem código, ou emitido
   *  antes da cifra (só o hash; o professor reemite). */
  codigo: string | null;
  totalSessoes: number;
  wpmMedio: number | null;
  precisaoMedia: number | null;
  ultimaAtividade: string | null;
  /** Tem foto de perfil: a tela pede GET /turmas/:id/alunos/:alunoId/foto; sem, as iniciais. */
  temFoto: boolean;
}

// O código de acesso em texto, na resposta de quem o emitiu.
export interface CodigoEmitido {
  codigo: string;
}

export interface ResultadoImportacao {
  adicionados: Aluno[];
  jaEstavam: string[];
  falhas: { nome: string; motivo: string }[];
}

export interface DesempenhoAluno {
  alunoId: string;
  totalSessoes: number;
  wpmMedio: number | null;
  precisaoMedia: number | null;
  sessoes: Sessao[];
}

// Os agregados de um aluno, como a lista e o importar devolvem.
interface Agregados {
  totalSessoes: number;
  wpmMedio: number | null;
  precisaoMedia: number | null;
  ultimaAtividade: string | null;
}

// Quem nunca treinou: médias null, nunca 0 (zero diria "treinou e fez 0 PPM").
const SEM_SESSOES: Agregados = { totalSessoes: 0, wpmMedio: null, precisaoMedia: null, ultimaAtividade: null };

// A tela lê o CSV e manda os nomes numa requisição só; o teto evita que um
// arquivo errado (uma planilha inteira) vire milhares de INSERTs.
const MAXIMO_DE_NOMES = 500;

// alunosturmas.Nome é VARCHAR(150). O mínimo é o mesmo do cadastro de conta.
const NOME_MINIMO = 2;
const NOME_MAXIMO = 150;

@Injectable()
export class AlunosService {
  constructor(private readonly banco: BancoService) {}

  // GET /turmas/:turmaId/alunos. Só os ativos, em ordem alfabética.
  async listar(identidade: Identidade, turmaId: string): Promise<Aluno[]> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, turmaId);

    const alunos = await this.banco.alunosturmas.findMany({
      where: { ClassID: turmaId, Ativo: true },
      orderBy: { Nome: 'asc' },
    });
    const agregados = await this.agregadosDaTurma(turmaId);
    // Quem tem foto, numa consulta só e sem trazer os bytes.
    const comFoto = new Set(
      (
        await this.banco.alunosturmas.findMany({
          where: { ClassID: turmaId, Ativo: true, Foto: { not: null } },
          select: { AlunoID: true },
        })
      ).map((aluno) => aluno.AlunoID),
    );
    return alunos.map((aluno) => alunoNaForma(aluno, agregados.get(aluno.AlunoID) ?? SEM_SESSOES, comFoto.has(aluno.AlunoID)));
  }

  // GET /turmas/:turmaId/alunos/:alunoId/foto. O professor LÊ a foto dos
  // alunos das turmas dele; de outra conta ou de outra turma, o mesmo 404.
  async foto(identidade: Identidade, turmaId: string, alunoId: string): Promise<ImagemDaFoto> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, turmaId);
    const linha = await this.banco.alunosturmas.findFirst({
      where: { AlunoID: alunoId, ClassID: turmaId },
      select: { Foto: true },
    });
    if (!linha) {
      throw new NotFoundException({ mensagem: 'Aluno não encontrado nesta turma.', codigo: 'NAO_ENCONTRADO' });
    }
    if (!linha.Foto) {
      throw semFoto();
    }
    return { imagem: webpComoDataUrl(linha.Foto) };
  }

  // POST /turmas/:turmaId/alunos/importar. Importação parcial vale: cada
  // nome cai numa de três listas, e uma falha não desfaz as outras.
  async importar(identidade: Identidade, turmaId: string, corpo: CorpoDaImportacao): Promise<ResultadoImportacao> {
    const professorId = professorDoToken(identidade);
    recusarProfessorIdNoCorpo(corpo);
    const nomes = corpo?.nomes;
    if (!Array.isArray(nomes) || nomes.length > MAXIMO_DE_NOMES) {
      throw dadosInvalidos(`Mande de 0 a ${MAXIMO_DE_NOMES} nomes numa lista.`);
    }
    await turmaDaConta(this.banco, professorId, turmaId);

    const resultado: ResultadoImportacao = { adicionados: [], jaEstavam: [], falhas: [] };
    // Os nomes já gravados na turma, pela chave de comparação. Inclui os
    // inativos: o UNIQUE (ClassID, Nome) do banco também os inclui.
    const naTurma = await this.nomesDaTurma(turmaId);
    const vistosNaLista = new Set<string>();

    for (const bruto of nomes) {
      // Item que não é texto (número, objeto, null) não vira aluno: sem
      // isto, { } seria gravado como "[object Object]".
      if (typeof bruto !== 'string') {
        resultado.falhas.push({ nome: JSON.stringify(bruto) ?? '', motivo: 'O nome precisa ser um texto.' });
        continue;
      }
      const nome = normalizarNome(bruto);
      const problema = problemaNoNome(nome);
      if (problema !== null) {
        resultado.falhas.push({ nome: bruto, motivo: problema });
        continue;
      }
      const chave = chaveDoNome(nome);
      if (vistosNaLista.has(chave)) {
        resultado.falhas.push({ nome: bruto, motivo: 'Nome repetido na lista.' });
        continue;
      }
      vistosNaLista.add(chave);

      const gravado = naTurma.get(chave);
      if (gravado !== undefined) {
        resultado.jaEstavam.push(gravado);
        continue;
      }
      await this.adicionar(turmaId, professorId, nome, resultado);
    }
    return resultado;
  }

  // POST /turmas/:turmaId/alunos. Um aluno só, sem CSV ("Adicionar aluno").
  // É a importação com uma lista de um nome: as mesmas regras (dono da
  // turma, nome válido, nome já na turma) e a mesma matrícula com código.
  // Só a resposta muda: o aluno novo, ou o erro, em vez das três listas.
  async adicionarUm(identidade: Identidade, turmaId: string, corpo: CorpoDoAlunoNovo): Promise<Aluno> {
    recusarProfessorIdNoCorpo(corpo);
    const { adicionados, jaEstavam, falhas } = await this.importar(identidade, turmaId, { nomes: [corpo?.nome] });
    if (jaEstavam.length > 0) {
      throw new ConflictException({
        mensagem: 'Já existe um aluno com esse nome nesta turma. Se for outra pessoa, acrescente o sobrenome.',
        codigo: 'ALUNO_DUPLICADO',
      });
    }
    if (falhas.length > 0) {
      throw dadosInvalidos(falhas[0].motivo);
    }
    return adicionados[0];
  }

  // DELETE /turmas/:turmaId/alunos/:alunoId. Apaga a matrícula, e o MySQL
  // apaga em cascata as sessões dela; o código deixa de entrar na hora. O ID
  // em alunos só sai se não sobrou matrícula dele em outra turma. Se for
  // importado de novo, volta como matrícula nova, com outro código e sem
  // histórico.
  async remover(identidade: Identidade, turmaId: string, alunoId: string): Promise<void> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, turmaId);
    await this.alunoDaTurma(turmaId, alunoId);
    await this.banco.$transaction([
      this.banco.alunosturmas.delete({ where: { ClassID_AlunoID: { ClassID: turmaId, AlunoID: alunoId } } }),
      this.banco.alunos.deleteMany({ where: { ID: alunoId, alunosturmas: { none: {} } } }),
    ]);
  }

  // POST /turmas/:turmaId/alunos/:alunoId/codigo. Emite o código da
  // matrícula: o primeiro (aluno de antes do código de acesso) ou um novo
  // no lugar do anterior, que deixa de valer na hora. A matrícula, o estado
  // e o histórico ficam.
  async emitirCodigo(identidade: Identidade, turmaId: string, alunoId: string): Promise<CodigoEmitido> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, turmaId);
    await this.alunoDaTurma(turmaId, alunoId);
    // shortcut: colisão de hash (1 em ~10^12 por código) responde 500; com milhões de matrículas, sortear de novo.
    const { codigo, hash, cifrado } = gerarCodigoDeAcesso();
    await this.banco.alunosturmas.update({
      where: { ClassID_AlunoID: { ClassID: turmaId, AlunoID: alunoId } },
      data: { TokenHash: hash, TokenCifrado: cifrado },
    });
    return { codigo };
  }

  // GET /turmas/:turmaId/alunos/:alunoId/desempenho. Os agregados saem da
  // mesma lista de sessões que vai na resposta, para os números baterem.
  async desempenho(identidade: Identidade, turmaId: string, alunoId: string): Promise<DesempenhoAluno> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, turmaId);
    await this.alunoDaTurma(turmaId, alunoId);

    const linhas = await this.banco.sessionsprof.findMany({
      where: { AlunoID: alunoId, ClassID: turmaId },
      // Data_Sessao guarda milissegundos, e o ID desempata o que ainda empatar
      // (sessões que a fila envia juntas): a ordem não muda entre uma chamada e outra.
      orderBy: [{ Data_Sessao: 'asc' }, { ID: 'asc' }],
    });
    const sessoes = linhas.map(sessaoNaForma);
    const concluidas = sessoes.filter((sessao) => sessao.concluida);
    return {
      alunoId,
      totalSessoes: sessoes.length,
      wpmMedio: mediaInteira(concluidas.map((sessao) => sessao.wpm)),
      precisaoMedia: mediaInteira(concluidas.map((sessao) => sessao.precisao)),
      sessoes,
    };
  }

  // O aluno, só se for desta turma. De outra turma é o mesmo 404 de aluno
  // que não existe.
  private async alunoDaTurma(turmaId: string, alunoId: string) {
    const aluno = await this.banco.alunosturmas.findFirst({ where: { AlunoID: alunoId, ClassID: turmaId } });
    if (!aluno) {
      throw new NotFoundException({ mensagem: 'Aluno não encontrado nesta turma.', codigo: 'NAO_ENCONTRADO' });
    }
    return aluno;
  }

  // Chave de comparação -> nome como está gravado.
  private async nomesDaTurma(turmaId: string): Promise<Map<string, string>> {
    const alunos = await this.banco.alunosturmas.findMany({ where: { ClassID: turmaId }, select: { Nome: true } });
    return new Map(alunos.map((aluno) => [chaveDoNome(aluno.Nome), aluno.Nome]));
  }

  // Grava uma matrícula nova, "Aguardando primeiro acesso", com o código
  // dela, que vai em texto na resposta para o professor copiar ou imprimir.
  // O ProfessorID é o do token, já conferido como responsável (turmaDaConta);
  // a FK (ClassID, ProfessorID) confere de novo. Quem decide de verdade se o
  // nome já existe é o UNIQUE (ClassID, Nome) do banco: se a chave daqui e a
  // collation discordarem num caso raro, ou outra importação gravar o mesmo
  // nome ao mesmo tempo, o INSERT recusa (P2002) e o nome vai para
  // jaEstavam, como deveria.
  private async adicionar(turmaId: string, professorId: string, nome: string, resultado: ResultadoImportacao): Promise<void> {
    try {
      // O ID e a matrícula nascem juntos: se o nome colidir, a transação
      // desfaz o ID e não sobra aluno sem matrícula. O ID é sempre novo: o
      // CSV só traz o nome, e nome não prova que é a pessoa de outra turma.
      const { hash, cifrado } = gerarCodigoDeAcesso();
      const novo = await this.banco.$transaction(async (tx) => {
        const id = randomUUID();
        await tx.alunos.create({ data: { ID: id } });
        return tx.alunosturmas.create({
          data: { ClassID: turmaId, AlunoID: id, ProfessorID: professorId, Nome: nome, TokenHash: hash, TokenCifrado: cifrado },
        });
      });
      resultado.adicionados.push(alunoNaForma(novo, SEM_SESSOES));
    } catch (erro) {
      if (!(erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002')) {
        throw erro;
      }
      const gravado = await this.banco.alunosturmas.findFirst({ where: { ClassID: turmaId, Nome: nome } });
      resultado.jaEstavam.push(gravado?.Nome ?? nome);
    }
  }

  // Os agregados de todos os alunos da turma em duas consultas (e não duas
  // por aluno): uma conta todas as sessões e acha a última; a outra tira a
  // média só das concluídas — sessão em que o tempo estourou não entra na
  // média, como no mock.
  private async agregadosDaTurma(turmaId: string): Promise<Map<string, Agregados>> {
    const todas = await this.banco.sessionsprof.groupBy({
      by: ['AlunoID'],
      where: { ClassID: turmaId },
      _count: { _all: true },
      _max: { Data_Sessao: true },
    });
    const concluidas = await this.banco.sessionsprof.groupBy({
      by: ['AlunoID'],
      where: { ClassID: turmaId, Concluida: true },
      _avg: { WPM: true, Precisao: true },
    });
    const medias = new Map(concluidas.map((linha) => [linha.AlunoID, linha._avg]));

    const agregados = new Map<string, Agregados>();
    for (const linha of todas) {
      const media = medias.get(linha.AlunoID);
      agregados.set(linha.AlunoID, {
        totalSessoes: linha._count._all,
        wpmMedio: arredondarOuNull(media?.WPM),
        precisaoMedia: arredondarOuNull(media?.Precisao),
        ultimaAtividade: linha._max.Data_Sessao?.toISOString() ?? null,
      });
    }
    return agregados;
  }
}

// Funções soltas: não dependem do banco nem do Nest.

type LinhaDeAluno = {
  AlunoID: string;
  Nome: string;
  TokenHash: string | null;
  TokenCifrado: string | null;
  DataMatricula: Date | null;
  PrimeiroAcesso: Date | null;
};

function alunoNaForma(aluno: LinhaDeAluno, agregados: Agregados, temFoto = false): Aluno {
  return {
    id: aluno.AlunoID,
    nome: aluno.Nome,
    // Só a data ("2026-02-01"), como o contrato pede.
    entrouEm: aluno.DataMatricula ? diaDe(aluno.DataMatricula) : '',
    aguardandoPrimeiroAcesso: aluno.PrimeiroAcesso === null,
    temCodigo: aluno.TokenHash !== null,
    codigo: abrirCodigo(aluno.TokenCifrado),
    ...agregados,
    temFoto,
  };
}

// Pontas aparadas e espaço repetido do meio reduzido a um: a forma em que
// o nome é gravado.
function normalizarNome(valor: string): string {
  return valor.trim().replace(/\s+/g, ' ');
}

// Como o banco COMPARA o nome (collation utf8mb4_unicode_ci): sem
// diferença de maiúscula nem de acento. "ana pires" acha "Ána Pires". É a do mock (chaveDoNome em js/nucleo/mocks.ts).
function chaveDoNome(nome: string): string {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function problemaNoNome(nome: string): string | null {
  if (nome.length === 0) {
    return 'Nome vazio.';
  }
  if (nome.length < NOME_MINIMO || nome.length > NOME_MAXIMO) {
    return `O nome precisa ter de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres.`;
  }
  if (temCaractereDeControle(nome)) {
    return 'O nome tem caracteres inválidos.';
  }
  return null;
}
