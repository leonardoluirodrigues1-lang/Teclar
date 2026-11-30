-- TECLAR v10 | Código de acesso individual da matrícula, para um banco teclardb_v10 já criado
-- Quem instala do zero com DB_Teclar_v10.sql já tem isto.
-- Rode uma vez, no cliente mysql. NÃO pode ser rodado duas vezes (as colunas já existiriam).
--
-- Por quê: o professor importa a lista por CSV e cada matrícula (linha de
-- alunosturmas) ganha um código próprio. O aluno entra digitando só esse
-- código: ele diz QUEM entra e EM QUAL turma. O banco guarda só o hash
-- (SHA-256 em hexa) do código; o valor original aparece uma vez, ao professor.
--   TokenHash       NULL = matrícula ainda sem código (o professor emite)
--   PrimeiroAcesso  NULL = "Aguardando primeiro acesso"
--   ProfessorID     quem matriculou; o par (ClassID, ProfessorID) tem de
--                   existir em professoresturmas (o responsável pela turma)
--   DataMatricula   o antigo Data_Cadastro, renomeado (as datas ficam)
-- O mesmo AlunoID pode aparecer em turmas diferentes: a matrícula é o par
-- (ClassID, AlunoID), que já é a chave primária.
-- Um ALTER por mudança: o TiDB recusa várias mudanças dependentes num ALTER só.
USE teclardb_v10;

-- 1. O mesmo aluno em turmas diferentes. A FK de AlunoID precisa de um
--    índice começando por AlunoID; ele entra antes de o UNIQUE sair.
ALTER TABLE alunosturmas ADD INDEX idx_alunos_turmas_aluno (AlunoID);
ALTER TABLE alunosturmas DROP INDEX uq_alunos_turmas_aluno;

-- 2. A data da matrícula, gerada pelo banco.
ALTER TABLE alunosturmas RENAME COLUMN Data_Cadastro TO DataMatricula;

-- 3. O professor responsável, conferido pelo vínculo em professoresturmas.
ALTER TABLE professoresturmas ADD CONSTRAINT uq_professores_turmas_par UNIQUE (ClassID, ProfessorID);
ALTER TABLE alunosturmas ADD COLUMN ProfessorID VARCHAR(100) NULL AFTER AlunoID;
UPDATE alunosturmas a JOIN professoresturmas p ON p.ClassID = a.ClassID SET a.ProfessorID = p.ProfessorID;
ALTER TABLE alunosturmas MODIFY ProfessorID VARCHAR(100) NOT NULL;
ALTER TABLE alunosturmas ADD CONSTRAINT fk_alunos_turmas_professor
    FOREIGN KEY (ProfessorID) REFERENCES users(ID) ON DELETE RESTRICT;
ALTER TABLE alunosturmas ADD CONSTRAINT fk_alunos_turmas_responsavel
    FOREIGN KEY (ClassID, ProfessorID) REFERENCES professoresturmas(ClassID, ProfessorID) ON DELETE RESTRICT;

-- 4. O hash do código individual. UNIQUE: o login acha a matrícula por ele.
ALTER TABLE alunosturmas ADD COLUMN TokenHash CHAR(64) NULL AFTER Nome;
ALTER TABLE alunosturmas ADD CONSTRAINT uq_alunos_turmas_token UNIQUE (TokenHash);

-- 5. O estado da matrícula. Quem já tinha criado a senha já entrou: a
--    data da matrícula é a do primeiro acesso (o aluno se matriculava entrando).
ALTER TABLE alunosturmas ADD COLUMN PrimeiroAcesso TIMESTAMP NULL AFTER DataMatricula;
UPDATE alunosturmas SET PrimeiroAcesso = DataMatricula WHERE SenhaHash IS NOT NULL;
