/** Passed in the router state to the splitter page after a delete, so it can offer Undo. */
export type DeletedExpense = {
  id: string;
  description: string;
  /** One of the user's own personal expenses, not a group one. */
  personal?: boolean;
};
