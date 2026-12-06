import CarCard from "@/components/CarCard";

export default function CarCardPage({ params }: { params: { id: string } }) {
  return <CarCard id={params.id} />;
}
