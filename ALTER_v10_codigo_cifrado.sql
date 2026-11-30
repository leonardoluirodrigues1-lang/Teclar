-- TECLAR v10 | Código de acesso cifrado, para o professor ver sempre na aba Alunos
-- Quem instala do zero com DB_Teclar_v10.sql já tem isto.
-- Rode uma vez, depois do ALTER_v10_codigo_de_acesso.sql. NÃO pode ser rodado duas vezes.
--
-- Por quê: o código sumia depois da emissão e o professor precisa dele quando
-- o aluno esquece. O TokenHash continua sendo o único usado no login (busca
-- pelo hash); TokenCifrado é o mesmo código em AES-256-GCM, com a chave
-- TECLAR_CHAVE_CODIGOS que só o back conhece, e só volta a texto para o
-- professor responsável pela turma.
--   TokenCifrado  base64url de IV (12 bytes) + tag (16) + código cifrado;
--                 NULL = matrícula emitida antes desta mudança (o professor reemite)
USE teclardb_v10;

ALTER TABLE alunosturmas ADD COLUMN TokenCifrado VARCHAR(64) NULL AFTER TokenHash;
