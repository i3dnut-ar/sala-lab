// i3dNut SALA PRO — adaptador simulado para pruebas aisladas de LAB.
// No realiza llamadas de red, no genera audio real y no consume minutos.

export type SeparationStem = "vocals" | "drum" | "bass" | "back";

export type SeparationRequest = {
  jobId: string;
  sourceDurationSeconds: number;
  stems?: SeparationStem[];
};

export type SimulatedChannel = {
  channel: "Voz" | "Batería" | "Bajo" | "Resto";
  sourceStem: SeparationStem | "residual";
  simulated: true;
  audioGenerated: false;
};

export type SeparationResult = {
  jobId: string;
  provider: "simulation";
  status: "completed";
  channels: SimulatedChannel[];
  providerCalled: false;
  minutesCharged: 0;
  notice: "SIMULATION_ONLY_NO_AUDIO";
};

export interface SeparationAdapter {
  start(request: SeparationRequest): Promise<SeparationResult>;
}

const DEFAULT_STEMS: SeparationStem[] = ["vocals", "drum", "bass"];
const ALLOWED_STEMS = new Set<SeparationStem>(["vocals", "drum", "bass", "back"]);

function channelsFor(stems: SeparationStem[]): SimulatedChannel[] {
  const channels: SimulatedChannel[] = [];
  if (stems.includes("vocals")) {
    channels.push({ channel: "Voz", sourceStem: "vocals", simulated: true, audioGenerated: false });
  }
  if (stems.includes("drum")) {
    channels.push({ channel: "Batería", sourceStem: "drum", simulated: true, audioGenerated: false });
  }
  if (stems.includes("bass")) {
    channels.push({ channel: "Bajo", sourceStem: "bass", simulated: true, audioGenerated: false });
  }
  // El residual se representa como Resto. Si se solicita "back", no se duplica.
  channels.push({
    channel: "Resto",
    sourceStem: stems.includes("back") ? "back" : "residual",
    simulated: true,
    audioGenerated: false,
  });
  return channels;
}

export class SimulatedSeparationAdapter implements SeparationAdapter {
  async start(request: SeparationRequest): Promise<SeparationResult> {
    if (!request || typeof request.jobId !== "string" || request.jobId.trim().length === 0) {
      throw new Error("invalid_job_id");
    }
    if (!Number.isFinite(request.sourceDurationSeconds) || request.sourceDurationSeconds <= 0) {
      throw new Error("invalid_source_duration");
    }

    const stems = request.stems ?? DEFAULT_STEMS;
    if (!Array.isArray(stems) || stems.length === 0 || stems.some(stem => !ALLOWED_STEMS.has(stem))) {
      throw new Error("invalid_requested_stems");
    }

    return {
      jobId: `sim-${request.jobId}`,
      provider: "simulation",
      status: "completed",
      channels: channelsFor(stems),
      providerCalled: false,
      minutesCharged: 0,
      notice: "SIMULATION_ONLY_NO_AUDIO",
    };
  }
}
