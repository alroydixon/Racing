import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key');
  const expectedKey = process.env.TRACKMATE_WEBHOOK_SECRET || 'ZAP-TRACKMATE-2026';

  if (key !== expectedKey) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('track_beams')
    .select('*')
    .eq('id', 1)
    .single();

  if (error || !data) {
    return NextResponse.json({ p1: 0, s1: 0, p2: 0, s2: 0, a1: 0, a2: 0, a3: 0, g: 0, r1: 0, r2: 0 });
  }

  const state = data.tree_state || 'IDLE';

  return NextResponse.json(
    {
      p1: data.lane_1_pre_stage ? 1 : 0,
      s1: data.lane_1_stage ? 1 : 0,
      p2: data.lane_2_pre_stage ? 1 : 0,
      s2: data.lane_2_stage ? 1 : 0,
      a1: state === 'AMBER_1' || state === 'AMBER_3' ? 1 : 0,
      a2: state === 'AMBER_2' || state === 'AMBER_3' ? 1 : 0,
      a3: state === 'AMBER_3' ? 1 : 0,
      g: state === 'GREEN' ? 1 : 0,
      r1: state === 'RED_LANE_1' ? 1 : 0,
      r2: state === 'RED_LANE_2' ? 1 : 0,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}
