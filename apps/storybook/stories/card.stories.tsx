import { Badge } from "@stage/ui/components/badge";
import { Button } from "@stage/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@stage/ui/components/card";
import { Input } from "@stage/ui/components/input";
import { Label } from "@stage/ui/components/label";

import preview from "../.storybook/preview";

const meta = preview.meta({
  title: "Components/Card",
  component: Card,
  args: { className: "w-96" },
  argTypes: { size: { control: "inline-radio", options: ["default", "sm"] } },
  parameters: {
    docs: {
      description: {
        component:
          "Displays a card with header, content, and footer. Compose it from `CardHeader` (`CardTitle`, `CardDescription`, `CardAction`), `CardContent`, and `CardFooter`.",
      },
    },
  },
});

export const Login = meta.story({
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Login to your account</CardTitle>
        <CardDescription>Enter your email below to login to your account.</CardDescription>
        <CardAction>
          <Button variant="link">Sign up</Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="m@example.com" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" />
        </div>
      </CardContent>
      <CardFooter className="flex-col gap-2">
        <Button className="w-full">Login</Button>
        <Button variant="outline" className="w-full">
          Login with Google
        </Button>
      </CardFooter>
    </Card>
  ),
});

export const Small = meta.story({
  args: { size: "sm" },
  parameters: {
    docs: { description: { story: 'Use `size="sm"` for a smaller card with tighter spacing.' } },
  },
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Scheduled reports</CardTitle>
        <CardDescription>Get a summary of your agents' work by email.</CardDescription>
      </CardHeader>
      <CardContent>Daily at 08:00, to the whole team.</CardContent>
      <CardFooter>
        <Button size="sm">Set up scheduled reports</Button>
      </CardFooter>
    </Card>
  ),
});

export const Spacing = meta.story({
  args: { className: "w-96 [--card-spacing:--spacing(8)]" },
  parameters: {
    docs: {
      description: {
        story:
          "`--card-spacing` sets the card's padding and gaps. Override it with an arbitrary class on the `Card`.",
      },
    },
  },
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Roomy card</CardTitle>
        <CardDescription>Spacing is 32px instead of the default.</CardDescription>
      </CardHeader>
      <CardContent>Content breathes more.</CardContent>
    </Card>
  ),
});

export const Action = meta.story({
  parameters: {
    docs: {
      description: {
        story: "`CardAction` places a button or a badge in the top-right of the header.",
      },
    },
  },
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Nightly report</CardTitle>
        <CardDescription>Runs every day at 02:00.</CardDescription>
        <CardAction>
          <Badge variant="outline">Active</Badge>
        </CardAction>
      </CardHeader>
    </Card>
  ),
});
