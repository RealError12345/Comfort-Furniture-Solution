import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Last date of the closed year(s), or '' when nothing is closed. */
export function useClosedThrough(): string {
  const [date, setDate] = useState('');
  useEffect(() => {
    let live = true;
    void supabase.rpc('rpc_closed_through').then(({ data }) => {
      if (live && typeof data === 'string') setDate(data);
    });
    return () => {
      live = false;
    };
  }, []);
  return date;
}
