/*
  Run as a SQL login with dbcreator + securityadmin (or sysadmin) on BEBOP-DB.

  Creates:
    Database  : RamkoPrintDB
    Login/User: ramko_print_app
    Schema    : serialization tables (from schema.sql — run after this, or paste below)

  Server: 10.4.10.35 / BEBOP-DB
*/

USE master;
GO

IF DB_ID(N'RamkoPrintDB') IS NULL
BEGIN
  CREATE DATABASE RamkoPrintDB
    COLLATE SQL_Latin1_General_CP1_CI_AS;
  PRINT N'Created database RamkoPrintDB';
END
ELSE
  PRINT N'RamkoPrintDB already exists';
GO

-- App login (change password after first connect if desired)
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'ramko_print_app')
BEGIN
  CREATE LOGIN ramko_print_app
    WITH PASSWORD = N'RamkoPrint@Ramko2024!',
         CHECK_POLICY = OFF,
         CHECK_EXPIRATION = OFF;
  PRINT N'Created login ramko_print_app';
END
ELSE
  PRINT N'Login ramko_print_app already exists';
GO

USE RamkoPrintDB;
GO

IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'ramko_print_app')
BEGIN
  CREATE USER ramko_print_app FOR LOGIN ramko_print_app;
END
ALTER ROLE db_owner ADD MEMBER ramko_print_app;
PRINT N'Granted db_owner to ramko_print_app on RamkoPrintDB';
GO

PRINT N'Next: run server/serialization/schema.sql against RamkoPrintDB';
GO
