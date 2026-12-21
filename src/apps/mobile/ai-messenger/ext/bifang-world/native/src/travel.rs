//! Single unified island camera focus presets.
//!
//! All three logical spaces (Cabin, Studio, Garden) live on one open floating
//! island centered at `(0, 0, 0)`, so switching focus smoothly glides the
//! camera closer to that zone while keeping Bifang and every agent in view.
use glam::{Vec3, vec3};
use serde::Deserialize;

#[derive(Clone, Copy, Default, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Place {
    #[default]
    Cabin,
    Studio,
    Garden,
}

impl Place {
    pub fn name(self) -> &'static str {
        match self {
            Self::Cabin => "cabin",
            Self::Studio => "studio",
            Self::Garden => "garden",
        }
    }

    /// World-space camera look-at focus for each zone on the unified island.
    pub fn origin(self) -> Vec3 {
        match self {
            Self::Cabin => vec3(0., 0., 0.),
            Self::Studio => vec3(1.45, 0., -1.15),
            Self::Garden => vec3(0.55, 0., 1.45),
        }
    }

    /// Bifang's resting spot in each zone.
    fn anchor(self) -> Vec3 {
        match self {
            Self::Cabin => vec3(0.62, 0.735, -1.52),
            Self::Studio => vec3(1.55, 0.735, -0.35),
            Self::Garden => vec3(-0.15, 0.72, 1.95),
        }
    }
}

#[derive(Default)]
pub struct Travel {
    pub place: Place,
    pub from: Option<Place>,
    initialized: bool,
    start: Vec3,
    origin: Vec3,
    progress: f32,
}

fn ease(x: f32) -> f32 {
    let t = x.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

impl Travel {
    pub fn go(&mut self, next: Place, start: Vec3, reduce: bool) {
        if next != self.place {
            self.origin = self.camera();
            self.start = start;
            self.from = (self.initialized && !reduce).then_some(self.place);
            self.progress = 0.;
            self.place = next;
        }
        self.initialized = true;
        if reduce {
            self.from = None;
        }
    }

    pub fn advance(&mut self, dt: f32) {
        if self.from.is_some() {
            let duration = 0.85;
            self.progress = (self.progress + dt / duration).min(1.);
            if self.progress >= 1. {
                self.from = None;
            }
        }
    }

    pub fn camera(&self) -> Vec3 {
        if self.from.is_none() {
            return self.place.origin();
        }
        self.origin.lerp(self.place.origin(), ease(self.progress))
    }

    pub fn strength(&self) -> f32 {
        if self.from.is_none() {
            return 0.;
        }
        let k = ease(self.progress);
        4. * k * (1. - k)
    }

    pub fn turn(&self) -> f32 {
        (self.place.origin().x - self.origin.x).signum() * self.strength()
    }

    pub fn pet(&self) -> Vec3 {
        let target = self.place.anchor();
        if self.from.is_none() {
            return target;
        }
        let k = ease(self.progress / 0.96);
        self.start.lerp(target, k) + vec3(0., 0.24 * 4. * k * (1. - k), 0.)
    }
}

#[test]
fn visit_preserves_live_pose_and_reduced_motion_settles_immediately() {
    let mut t = Travel::default();
    t.go(Place::Studio, Vec3::ZERO, false);
    assert!(t.from.is_none());
    t.go(Place::Garden, t.pet(), false);
    t.advance(0.85);
    assert!(t.camera().distance(Place::Garden.origin()) < 0.001);
    let (camera, pet) = (t.camera(), t.pet());
    t.go(Place::Studio, pet, false);
    assert_eq!(t.camera(), camera);
    assert_eq!(t.pet(), pet);
    t.go(Place::Studio, pet, true);
    assert!(t.from.is_none());
    assert_eq!(t.pet(), Place::Studio.anchor());
    t.go(Place::Cabin, t.pet(), false);
    t.advance(0.849);
    assert!(t.pet().distance(Place::Cabin.anchor()) < 0.001);
    t.advance(0.02);
    let live = vec3(-1., 1., 1.);
    t.go(Place::Garden, live, false);
    assert_eq!(t.pet(), live);
}
