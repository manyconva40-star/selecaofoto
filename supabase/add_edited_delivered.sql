-- Migration: Adicionar controle de entrega das fotos editadas na tabela sessions
-- Execute este script no SQL Editor do Supabase

ALTER TABLE sessions
ADD COLUMN IF NOT EXISTS edited_delivered BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS edited_delivered_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_sessions_edited_delivered ON sessions(edited_delivered);
