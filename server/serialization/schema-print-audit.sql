/*
  Standalone migration — PrintAudit (who printed / when / what).
  Safe to re-run. Apply to RamkoPrintDB:

    sqlcmd -S 10.4.10.35 -d RamkoPrintDB -i server/serialization/schema-print-audit.sql

  Or: node server/serialization/provision-print-audit.mjs
*/

IF OBJECT_ID(N'dbo.PrintAudit', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PrintAudit (
    PrintAuditId   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PrintAudit PRIMARY KEY,
    EventId        NVARCHAR(64)   NOT NULL,
    PrintedAt      DATETIME2(3)   NOT NULL,
    [User]         NVARCHAR(128)  NOT NULL,
    Role           NVARCHAR(64)   NULL,
    Station        NVARCHAR(128)  NULL,
    Action         NVARCHAR(64)   NOT NULL,
    LabelName      NVARCHAR(256)  NULL,
    Sku            NVARCHAR(128)  NULL,
    Part           NVARCHAR(128)  NULL,
    Serials        NVARCHAR(MAX)  NULL,
    Copies         INT            NULL,
    Printer        NVARCHAR(256)  NULL,
    Method         NVARCHAR(64)   NULL,
    Host           NVARCHAR(128)  NULL,
    Port           INT            NULL,
    Success        BIT            NULL,
    Detail         NVARCHAR(MAX)  NULL,
    JobId          NVARCHAR(128)  NULL,
    BatchId        NVARCHAR(128)  NULL,
    Source         NVARCHAR(64)   NULL,
    CreatedAt      DATETIME2(3)   NOT NULL CONSTRAINT DF_PrintAudit_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT UQ_PrintAudit_EventId UNIQUE (EventId)
  );
  CREATE INDEX IX_PrintAudit_PrintedAt ON dbo.PrintAudit (PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_User ON dbo.PrintAudit ([User], PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_Action ON dbo.PrintAudit (Action, PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_Label ON dbo.PrintAudit (LabelName, PrintedAt DESC);
  PRINT N'Created dbo.PrintAudit';
END
ELSE
  PRINT N'dbo.PrintAudit already exists';
GO
