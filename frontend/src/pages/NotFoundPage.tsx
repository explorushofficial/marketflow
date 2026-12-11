import { Link } from "react-router-dom";
import { Card, Button } from "@/components/ui";

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Card className="max-w-md text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-accent">404</p>
        <h2 className="mt-1 text-lg font-semibold text-ink-primary">Page not found</h2>
        <p className="mt-2 text-xs text-ink-secondary">
          The requested route does not exist in MARKETFLOW.
        </p>
        <div className="mt-5 flex justify-center">
          <Link to="/">
            <Button variant="primary" size="sm">
              Return to Dashboard
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
