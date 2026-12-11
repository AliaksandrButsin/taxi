import ReviewForm from "@/components/ReviewForm";

export default function ReviewPage({
  params,
}: {
  params: { registrationNumber: string };
}) {
  return <ReviewForm registrationNumber={decodeURIComponent(params.registrationNumber)} />;
}
