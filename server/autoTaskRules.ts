export type AutoTaskActionType = 'ADD_DATE' | 'ADD_EXCESS_STOCK' | 'TREAT_R';

export function normalizeAutoTaskText(value: string): string {
  return String(value || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Verifica se a descrição de uma tarefa corresponde à ação automática interna indicada:
 * - ADD_DATE          -> "VERIFICAR R's e VALIDADES" (ao registar data em Validades ou Pastas Frutos Secos)
 * - ADD_EXCESS_STOCK  -> "ANÁLISE EXCESSO STOCK" (ao registar um excesso de stock em Stocks)
 * - TREAT_R           -> "DEPRECIADOS (PML / APP R's)" (ao tratar uma data em Validades)
 */
export function matchesAutoTaskAction(
  description: string,
  action: AutoTaskActionType
): boolean {
  const norm = normalizeAutoTaskText(description);
  if (!norm) return false;

  if (action === 'ADD_DATE') {
    return (
      norm.includes("VERIFICAR R'S") ||
      norm.includes('VERIFICAR RS') ||
      (norm.includes('VERIFICAR') && norm.includes('VALIDADE'))
    );
  }

  if (action === 'ADD_EXCESS_STOCK') {
    return (
      norm === 'ANALISE EXCESSO STOCK' ||
      (norm.includes('EXCESSO') && norm.includes('STOCK'))
    );
  }

  // TREAT_R -> DEPRECIADOS (PML / APP R's), DEPRECIADOS (PML), DEPRECIADOS (APP R's), DEPRECIADOS
  return norm.includes('DEPRECIAD');
}

export type AutoManagedTaskKind =
  | 'PRINCIPAL'
  | 'ADD_DATE'
  | 'ADD_EXCESS_STOCK'
  | 'TREAT_R';

/**
 * Identifica se uma tarefa pertence às 4 tarefas de marcação exclusivamente automática
 * (não editáveis manualmente por colaboradores).
 */
export function getAutoManagedTaskKind(task: {
  type?: string;
  description?: string;
}): AutoManagedTaskKind | null {
  if (task.type === 'PRINCIPAL') return 'PRINCIPAL';
  const desc = task.description || '';
  if (matchesAutoTaskAction(desc, 'ADD_DATE')) return 'ADD_DATE';
  if (matchesAutoTaskAction(desc, 'ADD_EXCESS_STOCK')) return 'ADD_EXCESS_STOCK';
  if (matchesAutoTaskAction(desc, 'TREAT_R')) return 'TREAT_R';
  return null;
}

export function getAutoManagedTaskBlockMessage(kind: AutoManagedTaskKind): string {
  switch (kind) {
    case 'PRINCIPAL':
      return 'A Tarefa Principal é assinalada automaticamente quando entra no menu Tarefas no seu dia de trabalho.';
    case 'ADD_DATE':
      return 'A tarefa "VERIFICAR R\'s e VALIDADES" é assinalada automaticamente quando regista uma data em Validades no dia da tarefa.';
    case 'ADD_EXCESS_STOCK':
      return 'A tarefa "ANÁLISE EXCESSO STOCK" é assinalada automaticamente quando regista um Excesso de Stock no dia da tarefa.';
    case 'TREAT_R':
      return 'A tarefa "DEPRECIADOS (PML / APP R\'s)" é assinalada automaticamente quando trata uma data em Validades.';
  }
}
