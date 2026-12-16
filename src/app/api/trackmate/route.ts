import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

function getTodaySastDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('x-trackmate-key');
    const expectedKey = process.env.TRACKMATE_WEBHOOK_SECRET || 'ZAP-TRACKMATE-2026';

    if (authHeader !== expectedKey) {
      return NextResponse.json({ error: 'Unauthorized Trackmate bridge key' }, { status: 401 });
    }

    const body = await req.json();

    if (body.type === 'beam') {
      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (body.lane_1_pre_stage !== undefined) updates.lane_1_pre_stage = Boolean(body.lane_1_pre_stage);
      if (body.lane_1_stage !== undefined) updates.lane_1_stage = Boolean(body.lane_1_stage);
      if (body.lane_2_pre_stage !== undefined) updates.lane_2_pre_stage = Boolean(body.lane_2_pre_stage);
      if (body.lane_2_stage !== undefined) updates.lane_2_stage = Boolean(body.lane_2_stage);
      if (body.tree_state) updates.tree_state = body.tree_state;
      if (body.event_label) updates.last_beam_event = body.event_label;

      const { error } = await supabase.from('track_beams').update(updates).eq('id', 1);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      return NextResponse.json({ success: true, beam_updated: updates });
    }

    const {
      permanent_number,
      elapsed_seconds,
      reaction_seconds = 0,
      trap_speed_kmh = null,
      penalty_seconds = 0,
      status_note = 'OK',
      event_name = 'Main Event',
      event_date = getTodaySastDate(),
    } = body;

    if (!permanent_number || elapsed_seconds === undefined) {
      return NextResponse.json(
        { error: 'permanent_number and elapsed_seconds are required' },
        { status: 400 }
      );
    }

    const { data: driver, error: driverErr } = await supabase
      .from('race_entries')
      .select('id, full_name, permanent_number')
      .eq('permanent_number', Number(permanent_number))
      .single();

    if (driverErr || !driver) {
      return NextResponse.json(
        { error: `No registered driver found for car #${permanent_number}` },
        { status: 404 }
      );
    }

    const totalMs = Math.round(Number(elapsed_seconds) * 1000);
    const reactionMs = Math.round(Number(reaction_seconds) * 1000);
    const penaltyMs = Math.round(Number(penalty_seconds) * 1000);
    const isValid = status_note === 'OK';

    const { error: insertErr } = await supabase.from('race_runs').insert([
      {
        entry_id: driver.id,
        event_name,
        event_date,
        total_time_ms: totalMs,
        reaction_time_ms: reactionMs,
        penalty_ms: penaltyMs,
        trap_speed_kmh: trap_speed_kmh ? Number(trap_speed_kmh) : null,
        status_note,
        is_valid: isValid,
      },
    ]);

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    await supabase.from('race_entries').update({ track_status: 'finished' }).eq('id', driver.id);
    await supabase
      .from('track_beams')
      .update({
        lane_1_pre_stage: false,
        lane_1_stage: false,
        tree_state: 'IDLE',
        last_beam_event: `FINISH BEAM: #${driver.permanent_number} (${((totalMs + penaltyMs) / 1000).toFixed(3)}s)`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);

    return NextResponse.json({
      success: true,
      driver: `#${driver.permanent_number} ${driver.full_name}`,
      event_date,
      final_time_s: ((totalMs + penaltyMs) / 1000).toFixed(3),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Invalid payload' }, { status: 500 });
  }
}
