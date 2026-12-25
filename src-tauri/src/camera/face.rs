//! Measures how far the eyes in a picture are open, with two small neural
//! networks: YuNet finds the face, and MediaPipe's face mesh its eyelids.

use super::{blinks::Look, models};
use rten::{Model, ModelOptions, NodeId, RunError, RunOptions, ThreadPool, ValueOrView};
use rten_tensor::NdTensorView;
use std::{path::Path, sync::Arc};

/// Size of the picture YuNet gets, in pixels.
const FINDER_SIZE: usize = 160;
/// It answers for cells of these sizes.
const STRIDES: [usize; 3] = [8, 16, 32];
/// Lowest score of a face, 0 to 1.
const FACE_SCORE: f32 = 0.6;
/// Shortest time between two searches for a face, in seconds.
const SEARCH_EVERY: f64 = 1.0;

/// While following a face, look this often for a much bigger one: it may be
/// somebody behind you, or a picture on the wall.
const LOOK_AROUND_EVERY: f64 = 5.0;
const MUCH_BIGGER: f32 = 1.5;

/// A face darker than this (0 to 1) is brightened to `BRIGHT` for the mesh:
/// in the dark, it takes shut eyes for open ones. Up to `LIGHT` that fades out,
/// or the openness would jump whenever the light goes over the limit.
const DARK: f32 = 0.15;
const LIGHT: f32 = 0.25;
const BRIGHT: f32 = 0.45;

/// A picture without a face is called too dark below this (0 to 1).
const TOO_DARK: f32 = 0.12;

/// Size of the picture the mesh gets, in pixels.
const MESH_SIZE: usize = 256;
/// The mesh wants to see this much more than the face itself.
const MARGIN: f32 = 1.5;
/// Points of the mesh: the outer and inner corner of the eye, then two pairs of
/// points on the upper and lower lid.
const LEFT_EYE: [usize; 6] = [33, 133, 160, 144, 158, 153];
const RIGHT_EYE: [usize; 6] = [263, 362, 385, 380, 387, 373];
/// The head is turned if one eye looks this much wider than the other.
const TURNED: f32 = 1.2;

pub type Point = (f32, f32);

fn distance(a: Point, b: Point) -> f32 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// The angle of the line from `a` to `b`.
fn angle(a: Point, b: Point) -> f32 {
    (b.1 - a.1).atan2(b.0 - a.0)
}

/// A picture in the format of webcams, YUYV: every pixel has its brightness,
/// every two share their color.
pub struct Picture<'a> {
    pub data: &'a [u8],
    pub width: usize,
    pub height: usize,
    /// Bytes from one line to the next.
    pub stride: usize,
}

impl Picture<'_> {
    /// Whether half of it or more is too dark to find a face in. A lamp or a
    /// window in the picture doesn't change that.
    pub fn is_dark(&self) -> bool {
        const EVERY: usize = 16;
        let mut light: Vec<u8> =
            (0..self.height).step_by(EVERY).flat_map(|y| (0..self.width).step_by(EVERY).map(move |x| self.data[y * self.stride + x * 2])).collect();
        let middle = light.len() / 2;
        // Black is 16 and white 235.
        (f32::from(*light.select_nth_unstable(middle).1) - 16.0) / 219.0 < TOO_DARK
    }

    /// At half the size, with 4 bytes for each pixel: red, green, blue, 255.
    pub fn half(&self) -> (usize, usize, Vec<u8>) {
        let (width, height) = (self.width / 2, self.height / 2);
        let pixel = |i: usize| {
            let [r, g, b] = self.rgb(((i % width * 2) as f32 + 0.5, (i / width * 2) as f32 + 0.5)).map(|c| c as u8);
            [r, g, b, 255]
        };
        (width, height, (0..width * height).flat_map(pixel).collect())
    }

    fn contains(&self, (x, y): Point) -> bool {
        x >= 0.0 && y >= 0.0 && x < (self.width - 1) as f32 && y < (self.height - 1) as f32
    }

    /// Red, green and blue (0 to 255) at a point between pixels; black outside.
    fn rgb(&self, (x, y): Point) -> [f32; 3] {
        if !self.contains((x, y)) {
            return [0.0; 3];
        }
        let (left, top) = (x as usize, y as usize);
        let (dx, dy) = (x - left as f32, y - top as f32);
        let at = top * self.stride + left * 2;
        let light = |i: usize| f32::from(self.data[i]);
        let upper = light(at) + (light(at + 2) - light(at)) * dx;
        let lower = light(at + self.stride) + (light(at + self.stride + 2) - light(at + self.stride)) * dx;
        // The color is coarser anyway, so the nearest one will do.
        let color = top * self.stride + left / 2 * 4;
        let (u, v) = (light(color + 1) - 128.0, light(color + 3) - 128.0);
        let y = 1.164 * (upper + (lower - upper) * dy - 16.0);
        [y + 1.596 * v, y - 0.392 * u - 0.813 * v, y + 2.017 * u].map(|c| c.clamp(0.0, 255.0))
    }
}

/// A square part of a picture, turned so that the eyes are level.
#[derive(Clone, Copy)]
struct Crop {
    center: Point,
    size: f32,
    angle: f32,
}

impl Crop {
    /// Where a point of the crop is in the picture; the crop goes from 0 to 1.
    fn in_picture(&self, (x, y): Point) -> Point {
        let (sin, cos) = self.angle.sin_cos();
        let (x, y) = ((x - 0.5) * self.size, (y - 0.5) * self.size);
        (self.center.0 + x * cos - y * sin, self.center.1 + x * sin + y * cos)
    }

    /// The crop for the next picture, from the points of the mesh in this one.
    fn next(&self, mesh: &[Point]) -> Self {
        let (mut min, mut max) = (mesh[0], mesh[0]);
        for p in mesh {
            min = (min.0.min(p.0), min.1.min(p.1));
            max = (max.0.max(p.0), max.1.max(p.1));
        }
        Self {
            center: self.in_picture(((min.0 + max.0) / 2.0, (min.1 + max.1) / 2.0)),
            size: self.size * (max.0 - min.0).max(max.1 - min.1) * MARGIN,
            angle: self.angle + angle(mesh[LEFT_EYE[0]], mesh[RIGHT_EYE[0]]),
        }
    }
}

/// The height of the eye's opening, as a part of its width. With the depth of
/// the points: that is steadier in the dark.
fn openness(mesh: &[[f32; 3]], eye: [usize; 6]) -> f32 {
    let [outer, inner, up1, low1, up2, low2] = eye.map(|i| mesh[i]);
    let distance = |a: [f32; 3], b: [f32; 3]| (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2]);
    (distance(up1, low1) + distance(up2, low2)) / (2.0 * distance(outer, inner))
}

/// The brightness of 24 lines across the middle half of an eye, from above it
/// to below it. Together they are as high as the eye is wide.
fn light_down(picture: &Picture, a: Point, b: Point, light: &mut Vec<f32>) {
    const LINES: i32 = 24;
    const ACROSS: i32 = 9;
    let along = (b.0 - a.0, b.1 - a.1);
    // Down in the picture, whichever corner comes first.
    let down = if along.0 > 0.0 { (-along.1, along.0) } else { (along.1, -along.0) };
    for line in 0..LINES {
        let y = (line as f32 + 0.5) / LINES as f32 - 0.5;
        let points = (0..ACROSS).map(|i| 0.25 + 0.5 * i as f32 / (ACROSS - 1) as f32);
        let sum: f32 = points.map(|x| picture.rgb((a.0 + along.0 * x + down.0 * y, a.1 + along.1 * x + down.1 * y))[1]).sum();
        light.push(sum / ACROSS as f32);
    }
}

/// Brightens the colors (0 to 1) of a dark face. `inside` of them are in the
/// picture; the black around it says nothing about the light.
fn brighten(colors: &mut [f32], inside: usize) {
    let mean = colors.iter().sum::<f32>() / inside.max(1) as f32;
    if mean < LIGHT {
        let fade = ((mean - DARK) / (LIGHT - DARK)).max(0.0);
        let power = (BRIGHT + (LIGHT - BRIGHT) * fade).ln() / mean.max(0.02).ln();
        let table: [f32; 256] = std::array::from_fn(|i| (i as f32 / 255.0).powf(power));
        for color in colors {
            *color = table[(*color * 255.0) as usize];
        }
    }
}

fn look(mesh: &[[f32; 3]]) -> Look {
    let width = |eye: [usize; 6]| {
        let [a, b] = [eye[0], eye[1]].map(|i| (mesh[i][0], mesh[i][1]));
        distance(a, b)
    };
    let (left, right) = (width(LEFT_EYE), width(RIGHT_EYE));
    Look {
        openness: (openness(mesh, LEFT_EYE) + openness(mesh, RIGHT_EYE)) / 2.0,
        turned: left.max(right) > left.min(right) * TURNED,
    }
}

/// A model with the inputs and outputs it is used with.
struct Net<const N: usize> {
    model: Model,
    input: NodeId,
    outputs: [NodeId; N],
}

impl<const N: usize> Net<N> {
    fn load(file: &Path, outputs: [&str; N]) -> Result<Self, Box<dyn std::error::Error>> {
        // Only what the two models need; all of it would add much to the program.
        let operators = rten::op_registry!(Add, Conv, MaxPool, PRelu, Pad, Relu, Reshape, Resize, Sigmoid, Transpose);
        let model = ModelOptions::with_ops(operators).load_file(file)?;
        let input = *model.input_ids().first().ok_or("a model without input")?;
        let mut ids = [input; N];
        for (id, name) in ids.iter_mut().zip(outputs) {
            *id = model.node_id(name)?;
        }
        Ok(Self { model, input, outputs: ids })
    }

    fn run(&self, shape: [usize; 4], input: &[f32], options: &RunOptions) -> Result<[Vec<f32>; N], RunError> {
        let input = ValueOrView::from(NdTensorView::from_data(shape, input));
        let outputs = self.model.run_n(vec![(self.input, input)], self.outputs, Some(options.clone()))?;
        let mut values = [const { Vec::new() }; N];
        for (values, output) in values.iter_mut().zip(outputs) {
            *values = output.into_tensor::<f32>().map(|t| t.into_data()).unwrap_or_default();
        }
        Ok(values)
    }
}

pub struct Eyes {
    finder: Net<12>,
    mesh: Net<2>,
    options: RunOptions,
    /// Where the face is, from the last picture.
    crop: Option<Crop>,
    /// When a face was last searched for.
    searched: Option<f64>,
    /// The points on the eyelids in the last picture; empty without a face.
    pub lids: Vec<Point>,
    /// For the blink test: all points of the mesh (x, y and depth; 0 to 1 in the
    /// crop), and the brightness down the middle of each eye. Only if `detailed`.
    pub mesh_points: Vec<f32>,
    pub eye_light: Vec<f32>,
    pub detailed: bool,
}

impl Eyes {
    pub fn load(folder: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let finder = Net::load(
            &folder.join(models::FINDER),
            [
                "cls_8", "obj_8", "bbox_8", "kps_8", "cls_16", "obj_16", "bbox_16", "kps_16", "cls_32", "obj_32", "bbox_32", "kps_32",
            ],
        )?;
        let mesh = Net::load(&folder.join(models::MESH), ["Identity", "Identity_1"])?;
        // By default, it would use every core.
        let mut options = RunOptions::default();
        options.thread_pool = Some(Arc::new(ThreadPool::with_num_threads(1)));
        Ok(Self { finder, mesh, options, crop: None, searched: None, lids: Vec::new(), mesh_points: Vec::new(), eye_light: Vec::new(), detailed: false })
    }

    /// What the eyes look like, None without a usable face. `time` is in seconds.
    pub fn look(&mut self, picture: &Picture, time: f64) -> Result<Option<Look>, RunError> {
        if self.crop.is_some() && self.searched.is_none_or(|last| time - last >= LOOK_AROUND_EVERY) {
            self.searched = Some(time);
            let followed = self.crop;
            let bigger = |found: &Crop| followed.is_none_or(|crop| found.size > crop.size * MUCH_BIGGER);
            if let Some(crop) = self.find(picture)?.filter(bigger) {
                if let Some(look) = self.measure(picture, crop)? {
                    return Ok(Some(look));
                }
                self.crop = followed; // it was no face after all
            }
        }
        if let Some(crop) = self.crop
            && let Some(look) = self.measure(picture, crop)?
        {
            return Ok(Some(look));
        }
        if self.searched.is_some_and(|last| time - last < SEARCH_EVERY) {
            return Ok(None);
        }
        self.searched = Some(time);
        match self.find(picture)? {
            Some(crop) => self.measure(picture, crop),
            None => Ok(None),
        }
    }

    /// Finds the biggest face.
    fn find(&self, picture: &Picture) -> Result<Option<Crop>, RunError> {
        const AREA: usize = FINDER_SIZE * FINDER_SIZE;
        let scale = picture.width.max(picture.height) as f32 / FINDER_SIZE as f32;
        let mut input = vec![0.0; 3 * AREA];
        for i in 0..AREA {
            // The mean of four points, or details smaller than a pixel would flicker.
            let (x, y) = ((i % FINDER_SIZE) as f32, (i / FINDER_SIZE) as f32);
            for (dx, dy) in [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)] {
                let [r, g, b] = picture.rgb(((x + dx) * scale - 0.5, (y + dy) * scale - 0.5));
                input[i] += b / 4.0;
                input[AREA + i] += g / 4.0;
                input[2 * AREA + i] += r / 4.0;
            }
        }
        let outputs = self.finder.run([1, 3, FINDER_SIZE, FINDER_SIZE], &input, &self.options)?;

        // Every cell that sees a face reports it: (score, crop).
        let mut faces: Vec<(f32, Crop)> = Vec::new();
        for (stride, output) in STRIDES.into_iter().zip(outputs.chunks(4)) {
            let [class, object, bounds, points] = output else { continue };
            for (i, (class, object)) in class.iter().zip(object).enumerate() {
                let score = (class.clamp(0.0, 1.0) * object.clamp(0.0, 1.0)).sqrt();
                if score < FACE_SCORE {
                    continue;
                }
                let cells = FINDER_SIZE / stride;
                let unit = stride as f32 * scale;
                let place = |p: &[f32]| (((i % cells) as f32 + p[0]) * unit, ((i / cells) as f32 + p[1]) * unit);
                let bounds = &bounds[i * 4..][..4];
                let (a, b) = (place(&points[i * 10..]), place(&points[i * 10 + 2..]));
                faces.push((
                    score,
                    Crop {
                        center: place(bounds),
                        size: bounds[2].max(bounds[3]).exp() * unit * MARGIN,
                        angle: if a.0 < b.0 { angle(a, b) } else { angle(b, a) },
                    },
                ));
            }
        }
        // The best report about the biggest face.
        let Some((_, biggest)) = faces.iter().copied().max_by(|a, b| a.1.size.total_cmp(&b.1.size)) else { return Ok(None) };
        let same = faces.iter().filter(|(_, crop)| distance(crop.center, biggest.center) < biggest.size / MARGIN / 2.0);
        Ok(same.max_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, crop)| *crop))
    }

    /// Runs the mesh on a part of the picture, and follows the face if there is one.
    fn measure(&mut self, picture: &Picture, crop: Crop) -> Result<Option<Look>, RunError> {
        const SIZE: f32 = MESH_SIZE as f32;
        self.lids.clear();
        self.mesh_points.clear();
        self.eye_light.clear();
        let (origin, right, down) = (crop.in_picture((0.0, 0.0)), crop.in_picture((1.0, 0.0)), crop.in_picture((0.0, 1.0)));
        let mut input = Vec::with_capacity(MESH_SIZE * MESH_SIZE * 3);
        let mut inside = 0;
        for i in 0..MESH_SIZE * MESH_SIZE {
            let (x, y) = ((i % MESH_SIZE) as f32 / SIZE, (i / MESH_SIZE) as f32 / SIZE);
            let place = |origin, right, down| origin + (right - origin) * x + (down - origin) * y;
            let point = (place(origin.0, right.0, down.0), place(origin.1, right.1, down.1));
            inside += 3 * usize::from(picture.contains(point));
            let rgb = picture.rgb(point);
            input.extend(rgb.map(|c| c / 255.0));
        }
        brighten(&mut input, inside);
        let [points, score] = self.mesh.run([1, MESH_SIZE, MESH_SIZE, 3], &input, &self.options)?;
        // The score is a logit: above 0 is more likely a face than not.
        if score.first().is_none_or(|&score| score <= 0.0) {
            self.crop = None;
            return Ok(None);
        }
        let deep: Vec<[f32; 3]> = points.as_chunks().0.iter().map(|point: &[f32; 3]| point.map(|v| v / SIZE)).collect();
        let mesh: Vec<Point> = deep.iter().map(|&[x, y, _]| (x, y)).collect();
        self.lids.extend(LEFT_EYE.iter().chain(&RIGHT_EYE).map(|&i| crop.in_picture(mesh[i])));
        if self.detailed {
            self.mesh_points.extend(deep.iter().flatten());
            for eye in [LEFT_EYE, RIGHT_EYE] {
                light_down(picture, crop.in_picture(mesh[eye[0]]), crop.in_picture(mesh[eye[1]]), &mut self.eye_light);
            }
        }
        self.crop = Some(crop.next(&mesh));
        Ok(Some(look(&deep)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(a: Point, b: Point) -> bool {
        distance(a, b) < 0.01
    }

    #[test]
    fn reads_colors_between_pixels() {
        // Two lines of four pixels: black to white, then gray; no color but in the last two.
        let data = [16, 128, 235, 128, 235, 128, 235, 240, 126, 128, 126, 128, 126, 128, 126, 240];
        let picture = Picture { data: &data, width: 4, height: 2, stride: 8 };
        let gray = |p| picture.rgb(p)[1].round();
        assert_eq!([gray((0.0, 0.0)), gray((0.5, 0.0)), gray((1.0, 0.0)), gray((0.0, 0.5))], [0.0, 127.0, 255.0, 64.0]);
        // Red is the V of the pair.
        let [r, g, b] = picture.rgb((2.0, 0.5));
        assert!(r > b && b > g);
        let (width, height, pixels) = picture.half();
        assert_eq!((width, height, pixels.len(), pixels[3]), (2, 1, 8, 255));
        assert!(pixels[0] == pixels[1] && pixels[4] > pixels[6]);
        assert_eq!([picture.rgb((-0.1, 0.0)), picture.rgb((3.0, 0.0)), picture.rgb((0.0, 1.0))], [[0.0; 3]; 3]);
    }

    #[test]
    fn a_lamp_does_not_light_a_dark_picture() {
        let dark = |y: fn(usize) -> u8| {
            let data: Vec<u8> = (0..64 * 64).flat_map(|i| [y(i % 64), 128]).collect();
            Picture { data: &data, width: 64, height: 64, stride: 128 }.is_dark()
        };
        assert!(dark(|_| 25) && dark(|x| if x < 16 { 235 } else { 25 }));
        assert!(!dark(|_| 90) && !dark(|x| if x < 48 { 90 } else { 16 }));
    }

    #[test]
    fn crops_turn_with_the_head() {
        let crop = Crop { center: (100.0, 50.0), size: 40.0, angle: std::f32::consts::FRAC_PI_2 };
        assert!(near(crop.in_picture((0.5, 0.5)), (100.0, 50.0)));
        // Turned clockwise: the crop's right is the picture's down.
        assert!(near(crop.in_picture((1.0, 0.5)), (100.0, 70.0)));

        // A face in the right half, with level eyes.
        let mut mesh = vec![(0.75, 0.5); 478];
        (mesh[LEFT_EYE[0]], mesh[RIGHT_EYE[0]]) = ((0.5, 0.5), (1.0, 0.5));
        let next = crop.next(&mesh);
        assert!(near(next.center, (100.0, 60.0)));
        assert_eq!((next.size, next.angle), (30.0, crop.angle));
    }

    #[test]
    fn only_dark_faces_are_brightened() {
        let bright = |mut colors: [f32; 4], inside| {
            brighten(&mut colors, inside);
            colors
        };
        assert_eq!(bright([0.2, 0.5, 0.4, 0.4], 4), [0.2, 0.5, 0.4, 0.4]);
        let dark = bright([0.0, 0.1, 0.2, 0.1], 4);
        assert!(dark[0] == 0.0 && dark[1] > 0.35 && dark[2] > dark[1] && dark[2] < 1.0);
        // Half of it is outside the picture, and the rest is light enough.
        assert_eq!(bright([0.0, 0.0, 0.4, 0.4], 2), [0.0, 0.0, 0.4, 0.4]);
        // No jump at either limit.
        for limit in [DARK, LIGHT] {
            let [below, above] = [limit - 0.004, limit + 0.004].map(|light| bright([light; 4], 4)[0]);
            assert!((below - above).abs() < 0.02, "{below} {above}");
        }
    }

    #[test]
    fn openness_is_height_by_width() {
        let mut mesh = vec![[0.0; 3]; 478];
        for (i, p) in LEFT_EYE.into_iter().zip([(0.0, 0.0), (4.0, 0.0), (1.0, -1.0), (1.0, 1.0), (3.0, -0.5), (3.0, 0.5)]) {
            mesh[i] = [p.0, p.1, 0.0];
        }
        assert_eq!(openness(&mesh, LEFT_EYE), 0.375);
        // The other eye is narrower, and then as wide.
        mesh[RIGHT_EYE[1]] = [3.0, 0.0, 0.0];
        assert!(look(&mesh).turned);
        mesh[RIGHT_EYE[1]] = [4.0, 0.0, 0.0];
        assert!(!look(&mesh).turned);
    }
}
