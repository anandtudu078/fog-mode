import SharedTripView from "@/components/SharedTripView";

export const instant = false;

export default async function SharedTripPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  return <SharedTripView key={tripId} tripId={tripId} />;
}