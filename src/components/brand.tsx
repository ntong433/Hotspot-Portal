import Link from "next/link";
import { Icon } from "@/components/ui/icons";

export function Brand({
  inverse = false,
  name = "JayTech Internet",
  sublabel,
  href = "/",
}: {
  inverse?: boolean;
  name?: string;
  sublabel?: string;
  href?: string;
}) {
  return (
    <Link
      href={href}
      className={`brand-link-root ${inverse ? "text-white" : "text-body"}`}
    >
      <span className="brand-mark" aria-hidden="true">
        <Icon name="sector" size={17} />
      </span>
      <span className="admin-brand-text">
        <span className="brand-wordmark d-block">{name}</span>
        {sublabel && <span className="brand-sublabel">{sublabel}</span>}
      </span>
    </Link>
  );
}
