import heroImage from '@/assets/images/login-laundry-hero.jpg'
import { BrandLockup } from '@/components/ui/BrandLockup'
import { Icon } from '@/components/ui/Icon'
export function LoginHero() {
  return (
    <aside className="login-hero" aria-label="Zippy Laundry workspace">
      <img
        className="login-hero-image"
        src={heroImage}
        alt="Fresh white and blue towels in a bright, beautifully organised laundry atelier"
        width="1024"
        height="1536"
        fetchPriority="high"
      />
      <div className="login-hero-shade" />
      <div className="login-hero-top">
        <BrandLockup light />
        <span className="login-hero-edition">ADMIN + CRM</span>
      </div>
      <div className="login-hero-note" aria-hidden="true">
        <span>
          <Icon name="shirt" size={21} />
        </span>
        <div>
          A little more care.<small>In every detail.</small>
        </div>
      </div>
      <div className="login-hero-copy">
        <span className="login-hero-eyebrow">
          <span />
          EVERYDAY CARE. EXTRAORDINARY POSSIBILITIES.
        </span>
        <h2>
          Fresh thinking.
          <br />
          Beautifully <span>managed.</span>
        </h2>
        <p>
          Behind every fresh start is a great team.
          <br />
          Bring yours together, in one thoughtful workspace.
        </p>
        <div className="login-hero-tags">
          <span>Operations, simplified</span>
          <span>Customers, connected</span>
        </div>
      </div>
      <div className="login-hero-bottom">
        <span>Zippy Laundry</span>
        <span>A little less effort. A lot more possibility.</span>
      </div>
    </aside>
  )
}
