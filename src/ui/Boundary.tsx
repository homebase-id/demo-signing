import { Component, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'

type Props = {
  of: string // what it holds: with another one it starts anew
  link?: ReactNode // where else to go from here
  children: ReactNode
}

// What throws while it is drawn takes away this part of the page, and not all of it
export class Boundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(before: Props) {
    if (this.state.failed && before.of !== this.props.of) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="notice bad page" role="alert">
        <Icon name="error" />
        <div>
          <p>
            <strong>This cannot be shown.</strong> Something went wrong in this browser. Nothing that was stored or sent is lost.
          </p>
          <Button kind="text" onClick={() => this.setState({ failed: false })}>
            Try again
          </Button>
          {this.props.link}
        </div>
      </div>
    )
  }
}
