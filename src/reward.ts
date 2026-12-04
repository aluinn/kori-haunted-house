// ------------------------------------------------------------------------------------------
// THE WINNER'S DISCOUNT. Fill in the blanks when you are ready; nothing is invented for you.
//
// The code itself is NOT written here, because this repository is public. Set it as an
// environment variable called VITE_DISCOUNT_CODE in Vercel (or in a file named .env.local on
// this Mac, which is never committed). With no code set, the win screen shows no reward.
// ------------------------------------------------------------------------------------------
export const REWARD = {
  code: ((import.meta.env.VITE_DISCOUNT_CODE as string | undefined) ?? '').trim(),
  offer: '', // e.g. what the winner gets, in your words
  discount: '', // the terms line: the discount...
  expiry: '', // ...when it expires...
  limit: 'One use per customer', // ...and the limit
};
