-- Migration: Adicionar prazo de entrega em dias na tabela sessions
-- Execute este script no SQL Editor do Supabase

ALTER TABLE sessions
ADD COLUMN IF NOT EXISTS delivery_deadline_days INTEGER NOT NULL DEFAULT 30;
