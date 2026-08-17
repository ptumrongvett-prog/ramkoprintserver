/*
  Standalone migration — Operators (print codes) + AppUsers (sign-in roster).
  Safe to re-run. Apply to RamkoPrintDB:

    node server/serialization/provision-users.mjs
*/

IF OBJECT_ID(N'dbo.Operators', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Operators (
    OperatorId   NVARCHAR(80)  NOT NULL CONSTRAINT PK_Operators PRIMARY KEY,
    Name         NVARCHAR(64)  NOT NULL,
    CodeHash     CHAR(64)      NOT NULL,
    Active       BIT           NOT NULL CONSTRAINT DF_Operators_Active DEFAULT (1),
    CreatedAt    DATETIME2(3)  NOT NULL,
    UpdatedAt    DATETIME2(3)  NOT NULL,
    LastUsedAt   DATETIME2(3)  NULL,
    CreatedBy    NVARCHAR(64)  NULL,
    Source       NVARCHAR(64)  NULL,
    SyncedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_Operators_SyncedAt DEFAULT (SYSUTCDATETIME())
  );
  CREATE UNIQUE INDEX UX_Operators_CodeHash_Active
    ON dbo.Operators (CodeHash) WHERE Active = 1;
  CREATE INDEX IX_Operators_Name ON dbo.Operators (Name);
  CREATE INDEX IX_Operators_UpdatedAt ON dbo.Operators (UpdatedAt DESC);
  PRINT N'Created dbo.Operators';
END
ELSE
  PRINT N'dbo.Operators already exists';
GO

IF OBJECT_ID(N'dbo.AppUsers', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppUsers (
    Username     NVARCHAR(128) NOT NULL CONSTRAINT PK_AppUsers PRIMARY KEY,
    Role         NVARCHAR(64)  NOT NULL,
    Active       BIT           NOT NULL CONSTRAINT DF_AppUsers_Active DEFAULT (1),
    CreatedAt    DATETIME2(3)  NOT NULL,
    CreatedBy    NVARCHAR(128) NULL,
    Source       NVARCHAR(64)  NULL,
    EventId      NVARCHAR(64)  NULL,
    SyncedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_AppUsers_SyncedAt DEFAULT (SYSUTCDATETIME())
  );
  CREATE INDEX IX_AppUsers_Role ON dbo.AppUsers (Role, Active);
  CREATE INDEX IX_AppUsers_CreatedAt ON dbo.AppUsers (CreatedAt DESC);
  PRINT N'Created dbo.AppUsers';
END
ELSE
  PRINT N'dbo.AppUsers already exists';
GO
