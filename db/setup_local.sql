-- One-time local setup. Run as the PostgreSQL superuser (you will be asked for its password):
--   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -f db\setup_local.sql
-- Creates a limited role and an empty database for this project only.
-- The password below is for local development. Do not reuse it anywhere else.
CREATE ROLE ovitrap LOGIN PASSWORD 'ovitrap_dev';
CREATE DATABASE ovitrap OWNER ovitrap;
