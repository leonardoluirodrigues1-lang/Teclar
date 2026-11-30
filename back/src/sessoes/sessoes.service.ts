// A regra do grupo "Sessões" do CONTRATO-API.md:
//   POST /sessoes      o aluno grava o treino que acabou de fazer
//   GET  /sessoes/:id  o dono relê uma sessão (o F5 da tela de resultado)
//
// O aluno sai SEMPRE do token. A sessão só nasce se o exercício estiver
// atribuído à turma do aluno: sem essa regra, um aluno gravaria sessão num
// exercício que o professor nunca deu, e ela apareceria nos relatórios.
import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { matriculaDoToken } from '../autenticacao/token.js';
import type { Identidade } from '../autenticacao/token.js';
import { BancoService } from '../banco/banco.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { exigirLiberada, sequenciaDaSala } from './liberacao.js';
import { licoesConcluidas, lerLicoesPorNivel, nivelDe } from './nivel-escolar.js';
import { validarMedidas } from './medidas-da-sessao.js';
import type { CorpoComMedidas } from './medidas-da-sessao.js';
import { sessaoNaForma } from './sessao-escola.js';
import type { LinhaDeSessao, Sessao } from './sessao-escola.js';
import { dadosInvalidos } from '../dados-invalidos.js';
import { abertaParaAluno } from '../atribuicoes/posts.js';

// O corpo do POST como chega (DadosSessaoTreino no contrato), em
// snake_case como o motor da tela manda: o exercício, a turma e as medidas
// do motor (CorpoComMedidas). Os três ids de pessoa só existem aqui para
// serem RECUSADOS.
export interface CorpoDaSessao extends CorpoComMedidas {
  exercicio_id?: unknown;
  turma_id?: unknown;
  usuario_id?: unknown;
  alunoId?: unknown;
  professorId?: unknown;
}

// A sessão Escola com a turma, como POST e GET devolvem.
export interface SessaoEscola extends Sessao {
  turmaId: string;
}

// Nível pela regra do meu-desempenho (nivel-escolar.ts), já com esta sessão.
export interface RespostaSessaoEscola extends SessaoEscola {
  recordePessoal: boolean;
  nivelAtual: number;
  subiuDeNivel: boolean;
  proximoMarco: number;
}

// A sessão do Solo (tabela SessionsSolo), como GET /sessoes/:id devolve
// para token de conta.
export interface SessaoSolo {
  id: string;
  exerciseId: string;
  wpm: number;
  precisao: number;
  tempoSegundos: number;
  acertos: number;
  erros: number;
  concluida: boolean;
  xpGanho: number;
  data: string;
}

@Injectable()
export class SessoesService {
  constructor(private readonly banco: BancoService) {}

  // POST /sessoes. A ordem das conferências é de propósito: primeiro quem
  // pede (403, 400 de identidade, 401), depois o corpo (400), a turma e o
  // exercício (404) — assim um 404 nunca sai para um corpo que nem seria
  // aceito — e só então a ordem das atividades (403).
  async registrar(identidade: Identidade, corpo: CorpoDaSessao): Promise<RespostaSessaoEscola> {
    if (identidade.tipo !== 'aluno') {
      throw new ForbiddenException({
        mensagem: 'Só aluno grava sessão aqui: a do Solo é POST /solo/sessoes.',
        codigo: 'TIPO_INVALIDO',
      });
    }
    recusarIdDePessoaNoCorpo(corpo);
    const aluno = await this.alunoComSessaoValida(identidade);
    const exercicioId = idDoCorpo(corpo?.exercicio_id, 'exercicio_id');
    const turmaId = idDoCorpo(corpo?.turma_id, 'turma_id');
    const medidas = validarMedidas(corpo);

    // turma_id tem de ser a turma da matrícula do token (alunosturmas.ClassID). A FK composta (ClassID, AlunoID) também recusa. Turma de outro é 404, não 403.
    if (turmaId !== aluno.ClassID) {
      throw naoEncontrado('Exercício não encontrado nesta turma.');
    }
    // Reenvio da mesma tentativa (fila): devolve a gravada, antes das
    // conferências de atribuição e ordem, que podem ter mudado desde então.
    const repetida = await this.tentativaGravada(turmaId, aluno.AlunoID, medidas.TentativaID);
    if (repetida) {
      return repetida;
    }
    await this.exigirAtribuido(turmaId, exercicioId);
    exigirLiberada(exercicioId, await sequenciaDaSala(this.banco, turmaId, aluno.AlunoID));

    const melhorAntes = await this.melhorPpmAnterior(aluno.AlunoID, exercicioId);
    const licoesAntes = await licoesConcluidas(this.banco, aluno.AlunoID, turmaId);
    const porNivel = await lerLicoesPorNivel(this.banco);
    let gravada: LinhaDeSessao;
    try {
      gravada = await this.banco.sessionsprof.create({
        data: {
          ID: randomUUID(),
          AlunoID: aluno.AlunoID,
          ExerciseID: exercicioId,
          ClassID: turmaId,
          ...medidas,
        },
      });
    } catch (erro) {
      // Dois envios simultâneos da mesma tentativa: o UNIQUE recusa o segundo,
      // que devolve o registro do primeiro.
      const original = ehRepetido(erro)
        ? await this.tentativaGravada(turmaId, aluno.AlunoID, medidas.TentativaID)
        : null;
      if (!original) {
        throw erro;
      }
      return original;
    }
    const sessao = sessaoEscolaNaForma(gravada);
    // Nível: só sobe se esta sessão concluiu um exercício que ainda não
    // contava como lição.
    const antes = nivelDe(licoesAntes.size, porNivel);
    const licoesDepois = sessao.concluida ? new Set(licoesAntes).add(exercicioId).size : licoesAntes.size;
    const depois = nivelDe(licoesDepois, porNivel);
    // Recorde = PPM maior que o melhor anterior dele NESTE exercício. Na
    // primeira vez o "melhor anterior" é 0, como no mock: a primeira sessão
    // com PPM acima de zero já é recorde.
    return {
      ...sessao,
      recordePessoal: sessao.wpm > melhorAntes,
      nivelAtual: depois.nivelAtual,
      subiuDeNivel: depois.nivelAtual > antes.nivelAtual,
      proximoMarco: depois.proximoMarco,
    };
  }

  // GET /sessoes/:id. Só o DONO lê, e a tabela depende de quem pede:
  //   aluno -> SessionsProf, só as dele (AlunoID);
  //   conta -> SessionsSolo, só as da campanha dele (CampanhaID do jogador).
  // Sessão de outra pessoa é o mesmo 404 da que não existe: é a rota do F5
  // da tela de resultado, e trocar o ?sessao= da URL não pode mostrar o
  // treino de outra pessoa nem confirmar que ele existe.
  async obter(identidade: Identidade, id: string): Promise<SessaoEscola | SessaoSolo> {
    if (identidade.tipo === 'aluno') {
      const daEscola = await this.banco.sessionsprof.findFirst({
        where: { ID: id, AlunoID: identidade.id },
      });
      if (daEscola) {
        return sessaoEscolaNaForma(daEscola);
      }
    } else {
      const doSolo = await this.banco.sessionssolo.findFirst({
        where: { ID: id, campanhassolo: { JogadorID: identidade.id } },
      });
      if (doSolo) {
        return sessaoSoloNaForma(doSolo);
      }
    }
    throw naoEncontrado('Sessão não encontrada.');
  }

  // O aluno do token, se ainda pode treinar. Aluno removido ou desativado,
  // ou turma arquivada depois do login: a assinatura do token confere, mas
  // a sessão acabou. É o mesmo 401 do GET /auth/eu, para a tela voltar ao
  // login — e lá ele recebe o motivo de verdade (403 "turma arquivada").
  private async alunoComSessaoValida(identidade: Identidade) {
    const aluno = await this.banco.alunosturmas.findUnique({
      where: matriculaDoToken(identidade),
      include: { classesprof: { select: { Ativa: true } } },
    });
    if (!aluno || aluno.Ativo === false || aluno.classesprof.Ativa === false) {
      throw new UnauthorizedException({
        mensagem: 'Token inválido ou expirado.',
        codigo: 'TOKEN_INVALIDO',
      });
    }
    return aluno;
  }

  // A sessão já gravada com esta tentativa, na forma da resposta; null sem
  // tentativa ou sem registro. recordePessoal e subiuDeNivel false: a festa
  // foi do 1º envio. O nível é o de agora.
  private async tentativaGravada(
    turmaId: string,
    alunoId: string,
    tentativa: string | null,
  ): Promise<RespostaSessaoEscola | null> {
    if (tentativa === null) {
      return null;
    }
    const linha = await this.banco.sessionsprof.findFirst({
      where: { ClassID: turmaId, AlunoID: alunoId, TentativaID: tentativa },
    });
    if (!linha) {
      return null;
    }
    const licoes = await licoesConcluidas(this.banco, alunoId, turmaId);
    const { nivelAtual, proximoMarco } = nivelDe(licoes.size, await lerLicoesPorNivel(this.banco));
    return { ...sessaoEscolaNaForma(linha), recordePessoal: false, nivelAtual, subiuDeNivel: false, proximoMarco };
  }

  // O exercício tem de estar atribuído à turma e não pode estar arquivado.
  // Arquivar já apaga as atribuições, então o Ativo aqui é só segurança:
  // as sessões antigas num exercício arquivado ficam, mas nova não nasce.
  private async exigirAtribuido(turmaId: string, exercicioId: string): Promise<void> {
    // Agendada para depois de agora: ainda não existe para o aluno.
    const atribuicao = await this.banco.atribuicoesprof.findFirst({
      where: { ClassID: turmaId, ExerciseID: exercicioId, ...abertaParaAluno() },
      include: { exerciciosprof: { select: { Ativo: true } } },
    });
    if (!atribuicao || !atribuicao.exerciciosprof.Ativo) {
      throw naoEncontrado('Exercício não encontrado nesta turma.');
    }
  }

  // O maior PPM que ele já fez neste exercício (qualquer sessão, concluída
  // ou não, como no mock); 0 se nunca fez.
  private async melhorPpmAnterior(alunoId: string, exercicioId: string): Promise<number> {
    const resultado = await this.banco.sessionsprof.aggregate({
      where: { AlunoID: alunoId, ExerciseID: exercicioId },
      _max: { WPM: true },
    });
    return Number(resultado._max.WPM ?? 0);
  }
}

// Funções soltas: não dependem do banco nem do Nest.

// P2002 é o código do Prisma para "violou um UNIQUE".
export function ehRepetido(erro: unknown): boolean {
  return erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';
}

function sessaoEscolaNaForma(linha: LinhaDeSessao): SessaoEscola {
  return { ...sessaoNaForma(linha), turmaId: linha.ClassID };
}

// Exportada porque GET /solo/historico devolve a mesma sessão do Solo.
export function sessaoSoloNaForma(linha: Prisma.sessionssoloGetPayload<object>): SessaoSolo {
  return {
    id: linha.ID,
    exerciseId: linha.ExerciseID,
    wpm: Number(linha.WPM ?? 0),
    precisao: Number(linha.Precisao ?? 0),
    tempoSegundos: linha.Tempo_Gasto_Segundos ?? 0,
    acertos: linha.Acertos ?? 0,
    erros: linha.Erros ?? 0,
    concluida: linha.Concluida,
    xpGanho: linha.XPGanho,
    data: linha.Data_Sessao?.toISOString() ?? '',
  };
}

// usuario_id, alunoId e professorId são recusados, e não ignorados:
// ignorado, quem mandou acharia que escolheu de quem é a sessão, e ela
// iria para o dono do token.
function recusarIdDePessoaNoCorpo(corpo: CorpoDaSessao | undefined): void {
  for (const campo of ['usuario_id', 'alunoId', 'professorId'] as const) {
    if (corpo?.[campo] !== undefined) {
      throw dadosInvalidos(`O aluno sai do login: não mande ${campo}.`);
    }
  }
}

function idDoCorpo(valor: unknown, campo: string): string {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw dadosInvalidos(`Informe ${campo}.`);
  }
  return valor;
}

function naoEncontrado(mensagem: string): NotFoundException {
  return new NotFoundException({ mensagem, codigo: 'NAO_ENCONTRADO' });
}
