import { gql } from '@apollo/client';
import { EXPENSE_MONEY, type ExpenseMoney } from './money';

/** Something the caller bought just for themselves (DAN-135). Nobody else can read it. */
export type PersonalExpense = ExpenseMoney & {
  id: string;
  description: string;
  category: string | null;
  note: string | null;
  /** YYYY-MM-DD */
  date: string;
};

export type MySpending = {
  total: number;
  personal: number;
  groupShare: number;
  byCategory: { category: string | null; personal: number; groupShare: number }[];
  expenses: PersonalExpense[];
};

/**
 * Always read with fetchPolicy "no-cache": what it returns depends on who is asking, so it must
 * not stay in the cache for the next person who uses this browser.
 */
export const MY_SPENDING = gql`
  query MySpending($id: ID!) {
    splitter(id: $id) {
      id
      mySpending {
        total
        personal
        groupShare
        byCategory {
          category
          personal
          groupShare
        }
        expenses {
          id
          ${EXPENSE_MONEY}
          description
          category
          note
          date
        }
      }
    }
  }
`;

export type MySpendingData = { splitter: { id: string; mySpending: MySpending | null } | null };

export const ADD_PERSONAL_EXPENSE = gql`
  mutation AddPersonalExpense($splitterId: ID!, $input: AddPersonalExpenseInput!) {
    addPersonalExpense(splitterId: $splitterId, input: $input) {
      id
    }
  }
`;

export const UPDATE_PERSONAL_EXPENSE = gql`
  mutation UpdatePersonalExpense($id: ID!, $input: UpdatePersonalExpenseInput!) {
    updatePersonalExpense(id: $id, input: $input) {
      id
    }
  }
`;

export const DELETE_PERSONAL_EXPENSE = gql`
  mutation DeletePersonalExpense($id: ID!) {
    deletePersonalExpense(id: $id) {
      id
    }
  }
`;

export const RESTORE_PERSONAL_EXPENSE = gql`
  mutation RestorePersonalExpense($id: ID!) {
    restorePersonalExpense(id: $id) {
      id
    }
  }
`;
