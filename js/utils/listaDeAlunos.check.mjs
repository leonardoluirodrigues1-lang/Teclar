// Check de listaDeAlunos.ts: a leitura do CSV da importação de alunos.
//   node js/utils/listaDeAlunos.check.mjs
//
// Roda no .js gerado pelo tsc (npm run build), não no .ts.
import assert from 'node:assert/strict';
import { lerListaDeAlunos, modeloDaLista, nomesParaImportar } from './listaDeAlunos.js';

const DESTINO = { nome: '2º A', ano: 2026 };

// O modelo da pt2, com ; e BOM do Excel.
{
  const { linhas, erro } = lerListaDeAlunos('﻿nome_aluno;ano_turma;nome_turma\r\nAna Souza;2026;2º A\r\nBruno Lima;2026;2º A\r\n', DESTINO);
  assert.equal(erro, null);
  assert.deepEqual(linhas.map((l) => [l.linha, l.nome, l.problema]), [[2, 'Ana Souza', null], [3, 'Bruno Lima', null]]);
}

// O modelo antigo, com senha_aluno no meio: a senha é descartada na leitura.
{
  const { linhas } = lerListaDeAlunos('nome_aluno;senha_aluno;ano_turma;nome_turma\nAna Souza;segredo123;2026;2º A\n', DESTINO);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].problema, null);
  assert.ok(!JSON.stringify(linhas).includes('segredo123'), 'a senha não entra nas linhas');
}

// Outra turma, outro ano, repetido, curto, já na turma, linha sem nome e acento/maiúscula.
{
  const csv = [
    'nome_aluno;ano_turma;nome_turma',
    'Ana Souza;2026;2º A',
    'Caio Reis;2025;2º A',
    'Duda Lima;2026;3º B',
    'ana  souza;2026;2º a',
    'X;2026;2º A',
    ';2026;2º A',
    'Bruno Lima;;',
    'Éva Costa;2026;2º A',
  ].join('\n');
  const { linhas } = lerListaDeAlunos(csv, DESTINO, ['Eva Costa']);
  const por = Object.fromEntries(linhas.map((l) => [l.linha, l]));
  assert.equal(por[2].problema, null);
  assert.match(por[3].problema, /outra turma \(2025 · 2º A\)/);
  assert.match(por[4].problema, /outra turma \(2026 · 3º B\)/);
  assert.match(por[5].problema, /repetido \(igual ao da linha 2\)/);
  assert.match(por[6].problema, /de 2 a 150/);
  assert.equal(por[7], undefined, 'linha sem nome é ignorada');
  assert.equal(por[8].problema, null, 'ano e turma em branco não divergem');
  assert.equal(por[9].problema, null);
  assert.match(por[9].aviso, /Já está na turma/);
  assert.deepEqual(nomesParaImportar(linhas), ['Ana Souza', 'Bruno Lima', 'Éva Costa']);
}

// Sem cabeçalho: as colunas pela posição do modelo.
{
  const { linhas } = lerListaDeAlunos('Ana Souza;2026;2º A\nLia Melo\n', DESTINO);
  assert.deepEqual(linhas.map((l) => [l.linha, l.nome, l.problema]), [[1, 'Ana Souza', null], [2, 'Lia Melo', null]]);
}

// Cabeçalho sem a coluna do nome: erro do arquivo.
assert.match(lerListaDeAlunos('ano_turma;nome_turma\n2026;2º A\n', DESTINO).erro, /nome_aluno/);

// Turma sem ano: qualquer ano preenchido diverge.
assert.match(lerListaDeAlunos('nome_aluno;ano_turma\nAna Souza;2026\n', { nome: 'Oficina', ano: null }).linhas[0].problema, /outra turma/);

// O modelo: cabeçalho de três colunas e o ano e a turma preenchidos.
{
  const modelo = modeloDaLista(DESTINO);
  assert.deepEqual(modelo[0], ['nome_aluno', 'ano_turma', 'nome_turma']);
  assert.deepEqual(modelo[1], ['', '2026', '2º A']);
}

console.log('listaDeAlunos.check: ok');
