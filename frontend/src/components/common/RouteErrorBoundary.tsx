import React from "react";
import { Button } from "@/components/ui/button";

interface State {
  hasError: boolean;
  message: string;
}

export class RouteErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-lg py-16 text-center space-y-3">
          <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
            View failed to render
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {this.state.message || "An unexpected client error occurred."}
          </p>
          <Button
            variant="secondary"
            onClick={() => window.location.reload()}
          >
            Reload page
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
